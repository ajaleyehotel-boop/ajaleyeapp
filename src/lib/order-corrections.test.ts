import { expect, it, vi } from "vitest";
import { applyCorrection, prepareCorrection, type CorrectionOrder } from "./order-corrections";

const stamp = new Date("2026-12-17T12:00:00Z");
const order = {
  id:"order",reference:"ORD-123",updatedAt:stamp, status:"OPEN",serviceType:"WALK_IN", specialRequests:"No ice",
  totalMinor:100000n,discountMinor:0n,serviceChargeMinor:0n,taxMinor:0n,refunds:[],payments:[],debt:null,productionTickets:[{status:"NEW"}],
  items:[{id:"line",productId:"drink",product:{name:"Juice"},quantity:2,unitPriceMinor:50000n,totalMinor:100000n,destination:"INDOOR_BAR",
    _count:{productionEvents:0,tasks:0,varianceCases:0}}],
} as unknown as CorrectionOrder;
const change = { itemId:"line",quantity:1,updatedAt:stamp.toISOString() };
const db = {
  auditLog:{findFirst:vi.fn().mockResolvedValue(null)},
  orderItem:{delete:vi.fn(),create:vi.fn()},order:{update:vi.fn()},
};
const tx = db as unknown as Parameters<typeof prepareCorrection>[0];

it("prices an early correction from the original price and preserves before and after snapshots", async () => {
  const proposal = await prepareCorrection(tx, order, "hotel", change);
  expect(proposal).toMatchObject({ reviewRequired:false, before:{quantity:2,totalMinor:"100000"}, after:{quantity:1,totalMinor:"50000"} });
  await applyCorrection(tx, order, proposal);
  expect(db.orderItem.create).toHaveBeenCalledWith({ data:expect.objectContaining({ quantity:1,unitPriceMinor:50000n }) });
  expect(db.order.update).toHaveBeenCalledWith({ where:{id:"order"}, data:expect.objectContaining({totalMinor:{increment:-50000n}}) });
});
it("requires different levels of review and refuses stale edits", async () => {
  expect(await prepareCorrection(tx, {...order,productionTickets:[{status:"ACCEPTED"}]}, "hotel", change))
    .toMatchObject({reviewRequired:true,protectedRecord:false});
  expect(await prepareCorrection(tx, {...order,productionTickets:[{status:"COLLECTED"}]}, "hotel", change))
    .toMatchObject({reviewRequired:true,protectedRecord:true});
  await expect(prepareCorrection(tx, order, "hotel", {...change,updatedAt:new Date(0).toISOString()})).rejects.toThrow("order changed");
});
