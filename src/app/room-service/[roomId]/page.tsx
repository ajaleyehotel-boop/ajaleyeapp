import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { GuestRoomService } from "@/components/GuestRoomService";
import { getGuestMenu } from "@/lib/guest-menu-data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Room Service | Ajaleye Hotel & Suites", robots: { index: false, follow: false } };

export default async function RoomServicePage({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  if (roomId.length > 60) notFound();
  const token = roomId.startsWith("qr-") ? roomId : null;
  const room = await prisma.room.findFirst({
    where: { ...(token ? { roomServiceQrToken: token } : { id: roomId, roomServiceQrToken: null }), outlet: { type: "HOTEL" } },
    select: { id: true, number: true, displayName: true, outlet: { select: { propertyId: true } } },
  });
  if (!room) notFound();
  const products = await getGuestMenu(room.outlet.propertyId);
  return <GuestRoomService roomId={room.id} qrToken={token ?? undefined} roomNumber={room.number} roomName={room.displayName} products={products} />;
}
