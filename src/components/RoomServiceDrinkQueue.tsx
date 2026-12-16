import { prisma } from "@/lib/prisma";

export async function RoomServiceDrinkQueue({ propertyId }: { propertyId: string }) {
  const tickets = await prisma.productionTicket.findMany({
    where: {
      propertyId, department: { in: ["INDOOR_BAR", "LOUNGE"] }, status: { not: "COLLECTED" },
      order: { outlet: {propertyId,type:"HOTEL"}, status: { notIn: ["DRAFT", "CANCELLED", "VOIDED"] } },
    },
    select: { id: true, order: { select: {
      reference: true, specialRequests: true,
      reservation: { select: { room: { select: { number: true } } } },
      items: {
        where: { destination: { in: ["INDOOR_BAR", "LOUNGE"] } },
        select: { id: true, quantity: true, product: { select: { name: true } } },
      },
    } } },
    orderBy: { createdAt: "asc" }, take: 100,
  });

  return <section className="r7-panel">
    <h2>Reception &amp; Room Service Drinks</h2>
    {tickets.length ? <ul>{tickets.map(({ id, order }) => order && <li key={id}>
      <strong>{order.reservation ? `Room ${order.reservation.room.number}` : "Reception"} · {order.reference}</strong>
      <ul>{order.items.map((item) => <li key={item.id}>{item.quantity.toString()} × {item.product.name}</li>)}</ul>
      {order.specialRequests && <p>{order.specialRequests}</p>}
    </li>)}</ul> : <p>No reception or room service drinks awaiting collection.</p>}
  </section>;
}
