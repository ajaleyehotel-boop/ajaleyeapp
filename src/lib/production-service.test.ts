import { describe, expect, it, vi } from "vitest";
import { completeDrinkProduction, recordItemIssue, recordItemProduction, transitionProductionTicket } from "./production-service";

const shiftActor = { id: "cook-1", propertyId: "property-1", shiftId: "shift-1" };
const stationActor = {
  id: "cook-1",
  propertyId: "property-1",
  shiftId: null,
  stationAccountId: "station-1",
  deviceId: "kitchen-device-1",
};
const item = {
  id: "item-1",
  productId: "product-1",
  quantity: 3,
  destination: "KITCHEN",
  productionEvents: [] as Array<{ type: string; quantity: number }>,
};

function issueTransaction(overrides: Partial<typeof item> = {}) {
  const create = vi.fn().mockResolvedValue({ id: "issued-event-1" });
  return {
    create,
    tx: {
      productionTicket: {
        findFirst: vi.fn().mockResolvedValue({
          id: "ticket-1",
          status: "READY",
          order: { staffId: "server-1", items: [{ ...item, ...overrides }] },
        }),
      },
      productionEvent: { create },
    } as never,
  };
}

function transitionTransaction(items: Array<{ id: string; quantity: number; productionEvents: Array<{ type: string; quantity: number }> }>) {
  const create = vi.fn().mockResolvedValue({});
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  return {
    create,
    updateMany,
    tx: {
      productionTicket: {
        findFirst: vi.fn().mockResolvedValue({ id: "ticket-1", status: "READY", version: 2, order: { items } }),
        updateMany,
      },
      productionEvent: { create },
    } as never,
  };
}

describe("production writes", () => {
  it("appends separate incremental events and preserves ordering employee attribution", async () => {
    const create = vi.fn().mockResolvedValue({});
    const tx = {
      productionTicket: {
        findFirst: vi.fn().mockResolvedValue({ id: "ticket-1", order: { staffId: "server-1", items: [item] } }),
      },
      productionEvent: { create },
    } as never;
    const result = await recordItemProduction(tx, shiftActor, {
      operationId: "op-1",
      orderId: "order-1",
      itemId: "item-1",
      department: "KITCHEN",
      values: { received: 3, prepared: 2, rejected: 1, extra: 0, remake: 1, waste: 0 },
      reason: "One portion was rejected",
    });
    expect(result.originalOrderingEmployeeId).toBe("server-1");
    expect(create).toHaveBeenCalledTimes(4);
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        employeeId: "cook-1",
        orderItemId: "item-1",
        type: "PREPARED",
        quantity: 2,
        shiftId: "shift-1",
        stationAccountId: null,
        deviceId: null,
      }),
    });
  });

  it("denies the wrong department before writes", async () => {
    const create = vi.fn();
    const tx = {
      productionTicket: {
        findFirst: vi.fn().mockResolvedValue({ id: "ticket-1", order: { staffId: "server-1", items: [{ ...item, destination: "LOUNGE" }] } }),
      },
      productionEvent: { create },
    } as never;
    await expect(recordItemProduction(tx, shiftActor, {
      operationId: "op",
      orderId: "order",
      itemId: "item-1",
      department: "KITCHEN",
      values: { received: 1, prepared: 1, rejected: 0, extra: 0, remake: 0, waste: 0 },
    })).rejects.toThrow("WRONG_PRODUCTION_DEPARTMENT");
    expect(create).not.toHaveBeenCalled();
  });

  it("requires reasons for rejection, extras, remakes and waste", async () => {
    const tx = {
      productionTicket: { findFirst: vi.fn().mockResolvedValue({ id: "ticket-1", order: { staffId: "server-1", items: [item] } }) },
      productionEvent: { create: vi.fn() },
    } as never;
    await expect(recordItemProduction(tx, shiftActor, {
      operationId: "op",
      orderId: "order",
      itemId: "item-1",
      department: "KITCHEN",
      values: { received: 1, prepared: 0, rejected: 1, extra: 0, remake: 0, waste: 0 },
    })).rejects.toThrow("PRODUCTION_REASON_REQUIRED");
  });

  it("records an explicit zero issue with station, device, server and worker attribution", async () => {
    const { tx, create } = issueTransaction();
    const result = await recordItemIssue(tx, stationActor, {
      operationId: "issue-op-1",
      orderId: "order-1",
      itemId: "item-1",
      department: "KITCHEN",
      quantity: 0,
      reason: "Nothing was handed to the server",
    });
    expect(result).toMatchObject({ originalOrderingEmployeeId: "server-1", issuedTotal: 0 });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: "ISSUED",
        quantity: 0,
        employeeId: "cook-1",
        shiftId: null,
        stationAccountId: "station-1",
        deviceId: "kitchen-device-1",
      }),
      select: { id: true },
    });
  });

  it("requires a reason for an explicit zero issue", async () => {
    const { tx, create } = issueTransaction();
    await expect(recordItemIssue(tx, stationActor, {
      operationId: "issue-op-1",
      orderId: "order-1",
      itemId: "item-1",
      department: "KITCHEN",
      quantity: 0,
    })).rejects.toThrow("ISSUED_QUANTITY_REASON_REQUIRED");
    expect(create).not.toHaveBeenCalled();
  });

  it("requires exactly one production provenance source", async () => {
    const { tx, create } = issueTransaction();
    await expect(recordItemIssue(tx, { ...stationActor, shiftId: "shift-1" }, {
      operationId: "issue-op-1",
      orderId: "order-1",
      itemId: "item-1",
      department: "KITCHEN",
      quantity: 3,
    })).rejects.toThrow("PRODUCTION_PROVENANCE_REQUIRED");
    expect(create).not.toHaveBeenCalled();
  });

  it("requires issue evidence for every Kitchen item before collection", async () => {
    const { tx, create, updateMany } = transitionTransaction([
      { id: "item-1", quantity: 2, productionEvents: [{ type: "ISSUED", quantity: 2 }] },
      { id: "item-2", quantity: 1, productionEvents: [] },
    ]);
    await expect(transitionProductionTicket(tx, stationActor, {
      operationId: "collect-op-1",
      orderId: "order-1",
      department: "KITCHEN",
      next: "COLLECTED",
    })).rejects.toThrow("ISSUED_QUANTITIES_INCOMPLETE");
    expect(updateMany).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("requires a reason when the final Kitchen-issued quantity differs from the server order", async () => {
    const { tx, create, updateMany } = transitionTransaction([
      { id: "item-1", quantity: 3, productionEvents: [{ type: "ISSUED", quantity: 2 }] },
    ]);
    await expect(transitionProductionTicket(tx, stationActor, {
      operationId: "collect-op-1",
      orderId: "order-1",
      department: "KITCHEN",
      next: "COLLECTED",
    })).rejects.toThrow("ISSUED_QUANTITY_REASON_REQUIRED");
    expect(updateMany).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("collects a mismatched Kitchen issue with a durable reason", async () => {
    const { tx, create } = transitionTransaction([
      { id: "item-1", quantity: 3, productionEvents: [{ type: "ISSUED", quantity: 2 }] },
    ]);
    await expect(transitionProductionTicket(tx, stationActor, {
      operationId: "collect-op-1",
      orderId: "order-1",
      department: "KITCHEN",
      next: "COLLECTED",
      reason: "The guest reduced the final quantity",
    })).resolves.toMatchObject({ status: "COLLECTED" });
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({
      type: "COLLECTED",
      reason: "The guest reduced the final quantity",
      reviewStatus: "PENDING_REVIEW",
      stationAccountId: "station-1",
      deviceId: "kitchen-device-1",
    }) });
  });

  it("does not impose Kitchen issue evidence on bar collection", async () => {
    const { tx } = transitionTransaction([{ id: "item-1", quantity: 2, productionEvents: [] }]);
    await expect(transitionProductionTicket(tx, shiftActor, {
      operationId: "collect-op-1",
      orderId: "order-1",
      department: "LOUNGE",
      next: "COLLECTED",
    })).resolves.toMatchObject({ status: "COLLECTED" });
  });

  it("records no-shift drink completion against the POS station and verified server", async () => {
    const create = vi.fn().mockResolvedValue({});
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const drinkItem = { id: "drink-item", productId: "drink-1", quantity: 2, productionEvents: [] };
    const findFirst = vi.fn()
      .mockResolvedValueOnce({ id: "drink-ticket", status: "NEW", order: { items: [drinkItem] } })
      .mockResolvedValueOnce({ id: "drink-ticket", status: "NEW", version: 0, order: { items: [drinkItem] } })
      .mockResolvedValueOnce({ id: "drink-ticket", status: "ACCEPTED", version: 1, order: { items: [drinkItem] } })
      .mockResolvedValueOnce({ id: "drink-ticket", status: "PREPARING", version: 2, order: { items: [{ ...drinkItem, productionEvents: [{ type: "PREPARED", quantity: 2 }] }] } });
    const tx = {
      productionTicket: { findFirst, updateMany },
      productionEvent: { create },
    } as never;
    await expect(completeDrinkProduction(tx, {
      id: "server-1",
      propertyId: "property-1",
      stationAccountId: "lounge-pos",
      deviceId: "pos-device-1",
    }, {
      operationId: "drink-op",
      orderId: "order-1",
      department: "LOUNGE",
    })).resolves.toMatchObject({ status: "READY" });
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({
      employeeId: "server-1",
      stationAccountId: "lounge-pos",
      shiftId: null,
      deviceId: "pos-device-1",
      department: "LOUNGE",
      type: "PREPARED",
    }) });
  });

  it("rejects a concurrent stale transition without writing an event", async () => {
    const event = vi.fn();
    const tx = {
      productionTicket: {
        findFirst: vi.fn().mockResolvedValue({ id: "ticket", status: "NEW", version: 2, order: { items: [] } }),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      productionEvent: { create: event },
    } as never;
    await expect(transitionProductionTicket(tx, shiftActor, {
      operationId: "op",
      orderId: "order",
      department: "KITCHEN",
      next: "ACCEPTED",
    })).rejects.toThrow("PRODUCTION_TICKET_CHANGED");
    expect(event).not.toHaveBeenCalled();
  });
});
