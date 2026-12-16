import { notFound } from "next/navigation";
import { GuestRoomService } from "@/components/GuestRoomService";
import { getGuestMenu } from "@/lib/guest-menu-data";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function RoomServicePreview() {
  if (process.env.NODE_ENV !== "development") notFound();
  const property = await prisma.property.findFirst({
    where: { outlets: { some: { type: "HOTEL" } } },
    orderBy: { id: "asc" },
    select: { id: true },
  });
  if (!property) return <main><h1>Room Service Preview</h1><p>The database has no hotel catalogue yet.</p></main>;
  const products = await getGuestMenu(property.id);
  return <GuestRoomService preview roomId="preview" roomNumber="204" products={products} />;
}
