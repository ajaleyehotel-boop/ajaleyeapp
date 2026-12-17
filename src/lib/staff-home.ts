import { serviceLocationLabel } from "@/lib/service-location-label";
import "server-only";
import { auth } from "../../auth";
import { prisma } from "@/lib/prisma";

export async function getStaffHomeData() {
  const session = await auth("staff");
  const sessionId = (session?.user as { id?: string } | undefined)?.id;
  if (!sessionId || sessionId === "local-owner") return null;
  const user = await prisma.user.findUnique({
    where: { id: sessionId },
    select: { id: true, name: true, staffId: true, role: true, active: true, permissions: true, outlets: { select: { outlet: { select: { id: true, name: true, type: true } } } } },
  });
  if (!user?.active || user.role === "OWNER") return null;
  const outletIds = user.outlets.map(item => item.outlet.id);
  const activeShift = await prisma.shift.findFirst({ where: { userId: user.id, endedAt: null }, include: { outlet: { select: { id: true, name: true, type: true } } }, orderBy: { startedAt: "desc" } });
  const orderOutletIds = activeShift ? [activeShift.outletId] : outletIds;
  const [openOrders, kitchenQueue, clarifications, recentOrders, recentAudit] = await Promise.all([
    prisma.order.count({ where: { staffId: user.id, status: { in: ["DRAFT", "OPEN", "SENT_TO_KITCHEN", "READY"] } } }),
    orderOutletIds.length ? prisma.order.count({ where: { outletId: { in: orderOutletIds }, status: { in: ["SENT_TO_KITCHEN", "READY"] } } }) : 0,
    prisma.varianceCase.count({ where: { salesStaffId: user.id, status: { in: ["PENDING_REVIEW", "RESPONSE_SUBMITTED"] } } }).catch(() => 0),
    prisma.order.findMany({ where: { staffId: user.id }, orderBy: { updatedAt: "desc" }, take: 5, select: { id: true, reference: true, status: true, updatedAt: true, table: { select: { name: true } }, outlet: { select: { name: true } }, items: { take: 2, select: { product: { select: { name: true } } } } } }),
    prisma.auditLog.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, action: true, description: true, createdAt: true } }),
  ]);
  const activities = [
    ...recentOrders.map(order => ({ id: `order-${order.id}`, kind: order.status === "READY" ? "ready" : "order", title: order.status === "READY" ? "Kitchen Ready" : "Order Updated", detail: `${order.reference} · ${order.table?.name ?? serviceLocationLabel(order.outlet.name)}${order.items.length ? ` · ${order.items.map(item => item.product.name).join(" & ")}` : ""}`, at: order.updatedAt })),
    ...recentAudit.map(item => ({ id: `audit-${item.id}`, kind: "notice", title: item.action.replaceAll("_", " "), detail: item.description, at: item.createdAt })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 5);
  const paymentDuty = user.permissions.some(permission => permission.startsWith("payment."));
  return { user, activeShift, openOrders, kitchenQueue, clarifications, activities, paymentDuty, primaryOutlet: activeShift?.outlet ?? user.outlets[0]?.outlet ?? null };
}
