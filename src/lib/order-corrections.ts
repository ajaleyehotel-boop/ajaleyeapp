import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { saleProductFilter } from "@/lib/stock-units";

export const correctionInput = z.object({
  updatedAt: z.iso.datetime(), itemId: z.string().optional(), productId: z.string().optional(),
  quantity: z.number().int().min(0).max(99).optional(), note: z.string().trim().max(200).optional(),
}).refine(change => (Boolean(change.itemId) && (change.quantity !== undefined || Boolean(change.productId))) || change.note !== undefined);

export const correctionOrderInclude = {
  items: { where: { quantity: { gt: 0 } }, include: { product: { select: { name: true } }, _count: { select: { productionEvents: true, tasks: true, varianceCases: true } } } },
  productionTickets: { select: { status: true, department: true } }, payments: { include: { refunds: true } },
  refunds: { select: { id: true } }, debt: { select: { orderId: true } },
} satisfies Prisma.OrderInclude;
export type CorrectionOrder = Prisma.OrderGetPayload<{ include: typeof correctionOrderInclude }>;
export type CorrectionInput = z.infer<typeof correctionInput>;
export type OrderCorrection = Awaited<ReturnType<typeof prepareCorrection>>;

export async function prepareCorrection(tx: Prisma.TransactionClient, order: CorrectionOrder, propertyId: string, change: CorrectionInput) {
  if (order.updatedAt.toISOString() !== change.updatedAt) throw Error("The order changed. Refresh and review it before saving.");
  if (["LODGING", "CAR_WASH"].includes(order.serviceType) || ["CANCELLED", "VOIDED", "DRAFT"].includes(order.status)) throw Error("This order cannot be edited.");
  const item = change.itemId ? order.items.find(line => line.id === change.itemId) : undefined;
  if (change.itemId && !item) throw Error("Choose an item on this order.");
  const originalQty = item ? Number(item.quantity) : 0;
  const quantity = change.quantity ?? originalQty;
  if (item && quantity === 0 && (order.items.length === 1 || change.productId)) throw Error("Use Cancel order to remove the last item, or choose a positive replacement quantity.");
  const replacement = change.productId && item && change.productId !== item.productId ? await tx.product.findFirst({
    where: { id: change.productId, propertyId, active: true, ...saleProductFilter,
      productionClass: item.destination === "KITCHEN" ? "FOOD" : "DRINK" },
    select: { id: true, name: true, priceMinor: true },
  }) : null;
  if (change.productId && item && change.productId !== item.productId && !replacement) throw Error("Choose an available replacement from the same service area.");
  const lineChanged = Boolean(item && (replacement || quantity !== originalQty));
  const beforeNote = order.specialRequests ?? "";
  if (!lineChanged && (change.note === undefined || change.note === beforeNote)) throw Error("Enter a change before saving.");
  const unit = replacement?.priceMinor ?? item?.unitPriceMinor ?? 0n;
  const delta = lineChanged && item ? unit * BigInt(quantity) - item.totalMinor : 0n;
  if (order.totalMinor + delta < 0n) throw Error("The revised total needs management review.");
  const served = await tx.auditLog.findFirst({ where: {
    propertyId, entityType: "Order", entityId: order.id, status: "Success",
    action: { in: ["MARK_SERVED", "DRINK_READY", "SERVE_DRINK", "SERVE_ALL_DRINKS"] },
  }, select: { id: true } });
  const protectedRecord = Boolean(served || order.debt || order.payments.length || order.refunds.length ||
    order.status === "COMPLETED" || order.productionTickets.some(ticket => ["PREPARING","READY","COLLECTED"].includes(ticket.status)) ||
    (item && Object.values(item._count).some(Boolean)) ||
    (lineChanged && (order.discountMinor || order.serviceChargeMinor || order.taxMinor)));
  return {
    change, reference: order.reference, version: change.updatedAt,
    before: { item: item?.product.name ?? null, quantity: item ? originalQty : null, note: beforeNote, totalMinor: order.totalMinor.toString() },
    after: { item: replacement?.name ?? item?.product.name ?? null, quantity: item ? quantity : null, note: change.note ?? beforeNote,
      totalMinor: (order.totalMinor + delta).toString() },
    line: lineChanged && item ? { id: item.id, productId: replacement?.id ?? item.productId, quantity, destination: item.destination,
      unitMinor: unit.toString(), deltaMinor: delta.toString() } : null,
    protectedRecord,
  };
}

export async function applyCorrection(tx: Prisma.TransactionClient, order: CorrectionOrder, correction: OrderCorrection, preserveCancelledLine = false) {
  const line = correction.line;
  if (line) {
    if (preserveCancelledLine && line.quantity === 0) {
      await tx.orderItem.update({ where: { id: line.id }, data: { quantity: 0, totalMinor: 0n } });
    } else await tx.orderItem.delete({ where: { id: line.id } });
    if (line.quantity) await tx.orderItem.create({ data: {
      orderId: order.id, productId: line.productId, quantity: line.quantity, destination: line.destination,
      unitPriceMinor: BigInt(line.unitMinor), totalMinor: BigInt(line.unitMinor) * BigInt(line.quantity),
    } });
  }
  const delta = BigInt(line?.deltaMinor ?? 0);
  const lastFoodRemoved = line?.destination === "KITCHEN" && line.quantity === 0
    && !order.items.some(item => item.destination === "KITCHEN" && item.id !== line.id);
  await tx.order.update({ where: { id: order.id }, data: {
    specialRequests: correction.after.note || null,
    subtotalMinor: { increment: delta }, totalMinor: { increment: delta },
    ...(lastFoodRemoved && ["SENT_TO_KITCHEN", "READY"].includes(order.status) ? { status: "OPEN" } : {}),
  } });
}
