import "server-only";
import { auth } from "../../auth";
import { prisma } from "@/lib/prisma";
import {hotelRoomNumbers} from "@/lib/hotel-room-types";

export async function getNewStaffOrderData() {
  const session = await auth(); const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id || id === "local-owner") return null;
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true, name: true, staffId: true, role: true, active: true, propertyId: true, permissions: true, shifts: { where: { endedAt: null }, orderBy: { startedAt: "desc" }, take: 1, include: { outlet: { select: { id: true, name: true, type: true } } } } } });
  if (!user?.active || user.role === "OWNER") return null;
  const shift = user.shifts[0]??null;
  const [products, tables, reservations] = await Promise.all([
    prisma.product.findMany({ where: { propertyId: user.propertyId, active: true }, select: { id: true, name: true, sku: true, category: true, priceMinor: true }, orderBy: { name: "asc" } }),
    prisma.diningTable.findMany({ where: { outlet: { propertyId: user.propertyId, type: { in: ["BAR", "LOUNGE"] } }, status: { not: "OUT_OF_SERVICE" } }, select: { id: true, name: true, status: true, outlet: { select: { type: true } } }, orderBy: { name: "asc" } }),
    prisma.reservation.findMany({ where: { status: "CHECKED_IN", room: { number:{in:hotelRoomNumbers},outlet: { propertyId: user.propertyId,type:"HOTEL" } } }, select: { id: true, guestId: true, guest: { select: { name: true } }, room: { select: { number: true } } }, orderBy: { actualCheckInAt: "desc" } }),
  ]);
  return { user, shift, products: products.map(product => ({ ...product, priceMinor: Number(product.priceMinor) })), tables, rooms: reservations.map(item => ({ reservationId: item.id, guestId: item.guestId, guest: item.guest.name, number: item.room.number })), guests: [] as {id:string;name:string;phone:string|null}[] };
}
