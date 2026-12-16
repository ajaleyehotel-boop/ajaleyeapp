import "server-only";
import { auth } from "../../auth";
import { prisma } from "@/lib/prisma";

export async function getStaffOrders() {
  const session = await auth("staff");
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id || id === "local-owner") return null;
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true, name: true, staffId: true, role: true, active: true, permissions: true, outlets: { select: { outlet: { select: { id: true, name: true } } } }, shifts: { where: { endedAt: null }, orderBy: { startedAt: "desc" }, take: 1, select: { id: true, duty: true, terminalId: true, startedAt: true } } } });
  if (!user?.active || user.role === "OWNER") return null;
  const orders = await prisma.order.findMany({ where: { staffId: id }, orderBy: { createdAt: "desc" }, take: 150, include: { outlet: { select: { id: true, name: true } }, table: { select: { name: true } }, guest: { select: { name: true } }, reservation: { include: { room: { select: { number: true } } } }, items: { include: { product: { select: { name: true } } }, orderBy: { id: "asc" } }, payments: { where: { status: { notIn: ["FAILED", "VOIDED", "REFUNDED"] } }, select: { amountMinor: true, status: true } } } });
  return { user, activeShift: user.shifts[0] ?? null, outlets: user.outlets.map(item => item.outlet), orders: orders.map(order => { const paidMinor = order.payments.reduce((sum, payment) => sum + Number(payment.amountMinor), 0); const location = order.table?.name ?? (order.reservation?.room.number ? `Room ${order.reservation.room.number}` : order.guest?.name ?? "Walk-in"); return { id: order.id, reference: order.reference, status: order.status, createdAt: order.createdAt.toISOString(), updatedAt: order.updatedAt.toISOString(), outlet: order.outlet, location, orderType: order.table ? "Dine In" : order.reservation ? "Room Service" : "Walk-in", totalMinor: Number(order.totalMinor), paidMinor, paymentStatus: paidMinor >= Number(order.totalMinor) && Number(order.totalMinor) > 0 ? "Paid" : paidMinor > 0 ? "Part Paid" : "Unpaid", items: order.items.map(item => ({ id: item.id, name: item.product.name, quantity: Number(item.quantity), unitPriceMinor: Number(item.unitPriceMinor), totalMinor: Number(item.totalMinor) })) }; }) };
}
