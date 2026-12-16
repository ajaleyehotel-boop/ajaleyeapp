import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";

type StayPin = { id: string; roomServicePinNonce: string | null };

export function stayPin(stay: StayPin) {
  if (!stay.roomServicePinNonce) return null;
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("Room service secret unavailable");
  const hash = createHmac("sha256", secret)
    .update(JSON.stringify(["room-service-stay-pin", stay.id, stay.roomServicePinNonce]))
    .digest();
  return String(hash.readUInt32BE(0) % 10_000).padStart(4, "0");
}

export function verifiesStay(pin: string, stay: StayPin) {
  const expected = stayPin(stay);
  return expected !== null && /^[0-9]{4}$/.test(pin)
    && timingSafeEqual(Buffer.from(pin), Buffer.from(expected));
}

export function randomStayPin(id: string, used: ReadonlySet<string>) {
  if (used.size >= 10_000) throw new Error("All four-digit room-service PINs are in use.");
  for (;;) {
    const nonce = randomUUID();
    const pin = stayPin({ id, roomServicePinNonce: nonce });
    if (pin && !used.has(pin)) return { nonce, pin };
  }
}

export async function activeRoomServiceStays(tx: Prisma.TransactionClient, propertyId: string) {
  return tx.reservation.findMany({
    where: { room: { outlet: { propertyId, type: "HOTEL" } }, status: "CHECKED_IN", actualCheckOutAt: null },
    select: { id: true, roomServicePinNonce: true, roomId: true },
    orderBy: [{ actualCheckInAt: "asc" }, { id: "asc" }],
  });
}

export async function allocateRoomServicePin(tx: Prisma.TransactionClient, propertyId: string, id: string, roomId: string) {
  const active = await activeRoomServiceStays(tx, propertyId);
  const previous = await tx.reservation.findFirst({
    where: { roomId, status: "CHECKED_OUT", roomServicePinNonce: { not: null } },
    orderBy: { actualCheckOutAt: "desc" },
    select: { id: true, roomServicePinNonce: true },
  });
  const used = new Set(active.filter(stay => stay.id !== id).map(stayPin).filter(pin => pin !== null));
  const previousPin = previous ? stayPin(previous) : null;
  if (previousPin) used.add(previousPin);
  return randomStayPin(id, used);
}
