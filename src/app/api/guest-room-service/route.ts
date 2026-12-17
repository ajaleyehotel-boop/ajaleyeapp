import { saleProductFilter } from "@/lib/stock-units";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { guestOrderSource, roomServiceEmployee, verifiesStay } from "@/lib/guest-room-service";
import { destinationForProduct } from "@/lib/production-policy";
import { defaultPaymentPoint } from "@/lib/staff-rules";
import { orderBalance } from "@/lib/accounting";
import { emitOperationalEvent } from "@/lib/operational-events";

const access = z.object({
  roomId: z.string().min(1).max(60),
  qrToken: z.string().startsWith("qr-").length(39).optional(),
  code: z.string().trim().regex(/^[0-9]{4}$/),
});
const schema = z.discriminatedUnion("action", [
  access.extend({ action: z.literal("orders") }),
  access.extend({
    action: z.literal("order"),
    requestId: z.uuid(),
    note: z.string().trim().max(200),
    items: z.array(z.object({
      productId: z.string().min(1).max(80), quantity: z.number().int().min(1).max(20),
      priceMinor: z.number().int().safe().nonnegative(),
    })).min(1).max(30),
  }),
]);

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Check your four-digit room-service PIN and order details." }, 400);
  const data = parsed.data;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const stays = await tx.reservation.findMany({
        where: { roomId: data.roomId, status: "CHECKED_IN", actualCheckOutAt: null, room: { roomServiceQrToken: data.qrToken ?? null, outlet: { type: "HOTEL" } } },
        orderBy: { actualCheckInAt: "desc" },
        take: 2,
        select: { id: true, roomServicePinNonce: true, roomServicePinFailures: true, roomServicePinLockedUntil: true, roomServiceStaffId: true, guestId: true, room: { select: { outletId: true, outlet: { select: { propertyId: true } } } } },
      });
      const [stay] = stays;
      if (stays.length !== 1 || !stay.roomServicePinNonce) {
        return json({ error: "This stay or QR code is no longer active. Ask Reception for help." }, 403);
      }
      const now = new Date();
      if (stay.roomServicePinLockedUntil && stay.roomServicePinLockedUntil > now) {
        return json({ error: "Too many incorrect PIN attempts. Try again in 15 minutes or ask Reception." }, 429);
      }
      if (!verifiesStay(data.code, stay)) {
        const failures = (stay.roomServicePinLockedUntil ? 0 : stay.roomServicePinFailures) + 1;
        const locked = failures >= 5;
        await tx.reservation.update({
          where: { id: stay.id },
          data: {
            roomServicePinFailures: failures,
            roomServicePinLockedUntil: locked ? new Date(now.getTime() + 15 * 60_000) : null,
          },
        });
        return locked
          ? json({ error: "Too many incorrect PIN attempts. Try again in 15 minutes or ask Reception." }, 429)
          : json({ error: "That room-service PIN is incorrect. Check the PIN from Reception." }, 403);
      }
      if (stay.roomServicePinFailures || stay.roomServicePinLockedUntil) {
        await tx.reservation.update({
          where: { id: stay.id },
          data: { roomServicePinFailures: 0, roomServicePinLockedUntil: null },
        });
      }
      const { outletId, outlet: { propertyId } } = stay.room;
      if (data.action === "orders") {
        const orders = await tx.order.findMany({
          where: { reservationId: stay.id, originDevice: guestOrderSource },
          orderBy: { createdAt: "desc" }, take: 20,
          select: {
            id:true,reference:true,status:true,totalMinor:true,productionTickets:{select:{status:true,department:true}},
            items:{where:{quantity:{gt:0}},select:{destination:true}},
            refunds:{select:{amountMinor:true}},
            payments:{select:{method:true,status:true,amountMinor:true,refunds:{select:{amountMinor:true}}}},
          },
        });
        const delivered = await tx.auditLog.findMany({
          where: { propertyId, entityType: "Order", entityId: { in: orders.map(({ id }) => id) }, action: "MARK_SERVED" },
          select: { entityId: true },
        });
        const servedIds = new Set(delivered.map(({ entityId }) => entityId));
        return json({ orders: orders.map(order => ({
          reference:order.reference,status:order.status,productionTickets:order.productionTickets.filter(ticket =>
            order.items.some(item => item.destination === ticket.department)),totalMinor:Number(order.totalMinor),
          delivered:servedIds.has(order.id),paid:orderBalance(order)===0n,
        })) });
      }

      const idempotencyKey = `guest:${stay.id}:${data.requestId}`;
      const existing = await tx.order.findUnique({ where: { idempotencyKey }, select: { reference: true, totalMinor: true } });
      if (existing) return json({ reference: existing.reference, totalMinor: Number(existing.totalMinor) });
      if (!stay.roomServiceStaffId) return json({ error: "Room service is temporarily unavailable. Please contact Reception." }, 409);
      const staff = await tx.user.findFirst({
        where: { ...roomServiceEmployee, id: stay.roomServiceStaffId, propertyId },
        select: { id: true },
      });
      if (!staff) return json({ error: "Room service is temporarily unavailable. Please contact reception." }, 409);

      const items = new Map(data.items.map((item) => [item.productId, item]));
      const products = await tx.product.findMany({
        where: { id: { in: [...items.keys()] }, propertyId, active: true, ...saleProductFilter, productionClass: { not: null } },
        select: { id: true, priceMinor: true, productionClass: true },
      });
      if (items.size !== data.items.length || products.length !== items.size
        || products.some((product) => product.priceMinor !== BigInt(items.get(product.id)!.priceMinor))) {
        return json({ error: "The menu has changed. Refresh the page and review your order." }, 409);
      }
      const lines = products.map((product) => {
        const quantity = items.get(product.id)!.quantity;
        const destination = destinationForProduct({ productionClass: product.productionClass, serviceLocation: "ROOM", requestedDestination: "INDOOR_BAR" });
        return { productId: product.id, quantity, destination, unitPriceMinor: product.priceMinor, totalMinor: product.priceMinor * BigInt(quantity) };
      });
      const departments = [...new Set(lines.map((line) => line.destination))];
      const total = lines.reduce((sum, line) => sum + line.totalMinor, 0n);
      const order = await tx.order.create({
        data: {
          reference: `ORD-${new Date().getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`,
          idempotencyKey, outletId, staffId: staff.id, reservationId: stay.id, guestId: stay.guestId,
          serviceType: "ROOM_SERVICE", serviceLocation: "ROOM", originDevice: guestOrderSource,
          intendedPaymentPoint: defaultPaymentPoint("ROOM"),
          status: departments.includes("KITCHEN") ? "SENT_TO_KITCHEN" : "OPEN",
          specialRequests: data.note || null, subtotalMinor: total, totalMinor: total,
          items: { create: lines },
          productionTickets: { create: departments.map((department) => ({
            propertyId,
            department,
            reference: `PRD-${randomUUID().slice(0, 10).toUpperCase()}`,
          })) },
        },
        select: { id: true, reference: true },
      });
      await tx.auditLog.create({ data: {
        propertyId, module: "Room Service", action: "GUEST_ORDER", status: "Success",
        entityType: "Order", entityId: order.id, description: `${order.reference} placed by a checked-in guest`,
      } });
      for (const department of departments) {
        await emitOperationalEvent(tx,{propertyId,audience:"STAFF",entityType:"Order",entityId:order.id,eventType:"GUEST_ORDER_RECEIVED",recordVersion:0,targetDepartment:department});
      }
      return json({ reference: order.reference, totalMinor: Number(total) }, 201);
    }, { isolationLevel: "Serializable" });
    return result;
  } catch {
    return json({ error: "Couldn’t confirm the request. Retry here to avoid a duplicate order." }, 503);
  }
}
