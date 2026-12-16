import "server-only";
import { auth } from "../../auth";
import { prisma } from "@/lib/prisma";

export async function getStaffShiftClose() {
  const session = await auth("staff");
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId || userId === "local-owner") return null;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, staffId: true, role: true, active: true } });
  if (!user?.active || user.role === "OWNER") return null;
  const shift = await prisma.shift.findFirst({ where: { userId, endedAt: null }, orderBy: { startedAt: "desc" }, include: { outlet: { select: { id: true, name: true, type: true } }, orders: { include: { items: { select: { quantity: true } }, payments: { where: { status: { notIn: ["FAILED", "VOIDED", "REFUNDED"] } }, select: { amountMinor: true } } } }, payments: { where: { status: { notIn: ["FAILED", "VOIDED", "REFUNDED"] } }, select: { id: true, method: true, amountMinor: true, refunds: { select: { amountMinor: true } } } } } });
  if (!shift) return { user, shift: null };
  const orderIds = shift.orders.map(order => order.id);
  const [cancelRequests, clarifications] = await Promise.all([
    orderIds.length ? prisma.notification.count({ where: { entityType: "OrderCancellationRequest", entityId: { in: orderIds } } }) : 0,
    prisma.varianceCase.count({ where: { salesStaffId: userId, createdAt: { gte: shift.startedAt }, status: { in: ["PENDING_REVIEW", "RESPONSE_SUBMITTED"] } } }),
  ]);
  const paymentTotal = (method:string) => shift.payments.filter(payment => payment.method === method).reduce((sum,payment)=>sum+Number(payment.amountMinor),0);
  const cashRefunds = shift.payments.filter(payment => payment.method === "CASH").flatMap(payment=>payment.refunds).reduce((sum,refund)=>sum+Number(refund.amountMinor),0);
  const cashSales = paymentTotal("CASH");
  const expectedCash = Number(shift.openingCashMinor) + cashSales - cashRefunds;
  const unpaidOrders = shift.orders.filter(order => order.payments.reduce((sum,payment)=>sum+Number(payment.amountMinor),0) < Number(order.totalMinor)).length;
  const preparedOrders = shift.orders.filter(order => ["READY","COMPLETED"].includes(order.status));
  const portionsPrepared = preparedOrders.flatMap(order=>order.items).reduce((sum,item)=>sum+Number(item.quantity),0);
  return { user, shift: { id: shift.id, duty: shift.duty, terminalId: shift.terminalId, startedAt: shift.startedAt.toISOString(), openingCashMinor: Number(shift.openingCashMinor), outlet: shift.outlet }, orderSummary: { ordersTaken: shift.orders.length, cancelRequests, unpaidOrders, clarifications }, kitchenSummary: { ticketsReceived: shift.orders.filter(order=>["SENT_TO_KITCHEN","READY","COMPLETED"].includes(order.status)).length, portionsPrepared, remakes: 0, waste: 0, kitchenOnlyItems: 0, unresolved: clarifications }, cashSummary: { openingCashMinor: Number(shift.openingCashMinor), cashSalesMinor: cashSales, cashRefundsMinor: cashRefunds, expectedCashMinor: expectedCash, nonCash: { posCard: paymentTotal("POS_CARD"), bankTransfer: paymentTotal("BANK_TRANSFER"), roomCharge: paymentTotal("ROOM_CHARGE"), online: paymentTotal("ONLINE"), complimentary: paymentTotal("COMPLIMENTARY") } } };
}
