import "server-only";
import { saleProductFilter } from "@/lib/stock-units";
import { auth } from "../../auth";
import { prisma } from "@/lib/prisma";
import {hotelRoomNumbers} from "@/lib/hotel-room-types";

export async function getNewStaffOrderData() {
  const session = await auth("staff"); const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id || id === "local-owner") return null;
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true, name: true, staffId: true, role: true, active: true, propertyId: true, permissions: true } });
  if (!user?.active || user.role === "OWNER") return null;
  const [products, tables, hotelRooms] = await Promise.all([
    prisma.product.findMany({ where: { propertyId: user.propertyId, active: true, ...saleProductFilter }, select: { id: true, name: true, sku: true, category: true, priceMinor: true, productionClass: true }, orderBy: { name: "asc" } }),
    prisma.diningTable.findMany({ where: { outlet: { propertyId: user.propertyId, type: { in: ["BAR", "LOUNGE"] } }, status: { not: "OUT_OF_SERVICE" } }, select: { id: true, name: true, status: true, outlet: { select: { type: true } } }, orderBy: { name: "asc" } }),
    prisma.room.findMany({
      where: { number: { in: hotelRoomNumbers }, outlet: { propertyId: user.propertyId, type: "HOTEL" } },
      select: {
        id: true, number: true, roomType: { select: { name: true } },
        reservations: {
          where: { status: "CHECKED_IN" }, orderBy: { actualCheckInAt: "desc" }, take: 1,
          select: { id: true, guestId: true, guest: { select: { name: true } } },
        },
      },
      orderBy: { number: "asc" },
    }),
  ]);
  const roomOptions = hotelRooms.map(({ id, number, roomType, reservations: [reservation] }) => ({
    id, number, roomType: roomType.name, reservationId: reservation?.id ?? null, guest: reservation?.guest.name ?? null,
  }));
  const rooms = hotelRooms.flatMap(({ number, roomType, reservations: [reservation] }) => reservation ? [{
    number, roomType: roomType.name, reservationId: reservation.id, guestId: reservation.guestId, guest: reservation.guest.name,
  }] : []);
  return { user, products: products.map(product => ({ ...product, priceMinor: Number(product.priceMinor) })), tables, rooms, roomOptions, guests: [] as {id:string;name:string;phone:string|null}[] };
}
