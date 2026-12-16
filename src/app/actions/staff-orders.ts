"use server";
import { revalidatePath } from "next/cache";
import { auth } from "../../../auth";
import { prisma } from "@/lib/prisma";

export async function requestOrderCancellation(formData: FormData) {
  const session = await auth("staff");
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const orderId = String(formData.get("orderId") ?? "");
  if (!userId || !orderId || userId === "local-owner") return;
  const order = await prisma.order.findFirst({ where: { id: orderId, staffId: userId, status: { in: ["DRAFT", "OPEN", "SENT_TO_KITCHEN", "READY"] } }, include: { outlet: { select: { propertyId: true, name: true } } } });
  if (!order) return;
  const exists = await prisma.notification.findFirst({ where: { propertyId: order.outlet.propertyId, entityType: "OrderCancellationRequest", entityId: order.id, readAt: null } });
  if (!exists) await prisma.$transaction([
    prisma.notification.create({ data: { propertyId: order.outlet.propertyId, outletId: order.outletId, type: "APPROVAL", title: `Cancellation requested: ${order.reference}`, body: `Order cancellation requires manager review at ${order.outlet.name}.`, entityType: "OrderCancellationRequest", entityId: order.id } }),
    prisma.auditLog.create({ data: { propertyId: order.outlet.propertyId, userId, module: "Staff Orders", action: "REQUEST_CANCELLATION", status: "Pending", entityType: "Order", entityId: order.id, description: `Requested cancellation of ${order.reference}` } }),
  ]);
  revalidatePath("/staff/orders");
}
