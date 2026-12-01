import "server-only";
import { auth } from "../../auth";
import { prisma } from "@/lib/prisma";

type ServiceSummary = { name: string; orders: number; revenueMinor: number; percentage: number; tone: string };
const empty = { connected: false, revenueTodayMinor: 0, activeOrders: 0, readyOrders: 0, overdueOrders: 0, unpaidOrders: 0, highValueOrders: 0, orders: [] as { id: string; reference: string; guestName: string; roomNumber: string | null; itemSummary: string; service: string; dueAt: string; amountMinor: number; paymentStatus: string; status: string }[], services: [] as ServiceSummary[] };
const serviceMeta = { WASHING: ["Washing", "green"], IRONING: ["Ironing", "gold"], WASH_AND_IRON: ["Wash & Iron", "blue"], DRY_CLEAN: ["Dry Clean", "purple"] } as const;

export async function getLaundryOverview() {
  try {
    const session = await auth();
    const userId = (session?.user as { id?: string } | undefined)?.id;
    const user = userId && userId !== "local-owner" ? await prisma.user.findUnique({ where: { id: userId }, select: { propertyId: true } }) : null;
    const propertyId = user?.propertyId ?? (await prisma.property.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } }))?.id;
    if (!propertyId) return { ...empty, connected: true };
    const now = new Date();
    const start = new Date(now); start.setHours(0, 0, 0, 0);
    const end = new Date(start); end.setDate(end.getDate() + 1);
    const records = await prisma.laundryOrder.findMany({ where: { propertyId }, orderBy: { createdAt: "desc" }, take: 100 });
    const today = records.filter((order) => order.createdAt >= start && order.createdAt < end);
    const active = records.filter((order) => !["DELIVERED", "CANCELLED"].includes(order.status));
    const revenueTodayMinor = today.filter((order) => order.paymentStatus === "PAID").reduce((sum, order) => sum + Number(order.amountMinor), 0);
    const services = Object.entries(serviceMeta).map(([key, [name, tone]]) => {
      const matching = active.filter((order) => order.service === key);
      return { name, tone, orders: matching.length, revenueMinor: today.filter((order) => order.service === key && order.paymentStatus === "PAID").reduce((sum, order) => sum + Number(order.amountMinor), 0), percentage: active.length ? Math.round(matching.length / active.length * 100) : 0 };
    });
    return { connected: true, revenueTodayMinor, activeOrders: active.length, readyOrders: active.filter((order) => order.status === "READY").length, overdueOrders: active.filter((order) => order.dueAt < now).length, unpaidOrders: active.filter((order) => order.paymentStatus === "UNPAID").length, highValueOrders: active.filter((order) => Number(order.amountMinor) > 2_000_000).length, services, orders: records.map((order) => ({ id: order.id, reference: order.reference, guestName: order.guestName, roomNumber: order.roomNumber, itemSummary: order.itemSummary, service: serviceMeta[order.service][0], dueAt: order.dueAt.toISOString(), amountMinor: Number(order.amountMinor), paymentStatus: order.paymentStatus, status: order.status })) };
  } catch { return empty; }
}
