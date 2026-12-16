import "server-only";
import { auth } from "../../auth";
import { prisma } from "@/lib/prisma";

export async function getStaffClarifications() {
  const session = await auth("staff");
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId || userId === "local-owner") return null;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, staffId: true, role: true, active: true, shifts: { where: { endedAt: null }, orderBy: { startedAt: "desc" }, take: 1, select: { id: true, duty: true, startedAt: true } } } });
  if (!user?.active || user.role === "OWNER") return null;
  const cases = await prisma.varianceCase.findMany({
    where: { salesStaffId: userId }, orderBy: { createdAt: "desc" }, take: 100,
    include: { order: { select: { id: true, reference: true, createdAt: true } }, product: { select: { name: true } }, outlet: { select: { name: true } }, kitchenStaff: { select: { name: true } } },
  });
  return { user, activeShift: user.shifts[0] ?? null, cases: cases.map(item => ({ id: item.id, reference: item.reference, orderId: item.order?.id??"", orderReference: item.order?.reference??item.sourceType, orderAt: item.order?.createdAt.toISOString()??item.createdAt.toISOString(), createdAt: item.createdAt.toISOString(), respondedAt: item.respondedAt?.toISOString() ?? null, status: item.status, product: item.product?.name ?? "Order total", outlet: item.outlet?.name??"Production", kitchenStaff: item.kitchenStaff?.name ?? "Kitchen team", salesQuantity: Number(item.salesQuantity), kitchenQuantity: Number(item.kitchenQuantity), response: item.salesResponse, managerDecision: item.managerDecision })) };
}
