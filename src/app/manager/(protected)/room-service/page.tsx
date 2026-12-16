import { RoomServiceQr } from "@/components/RoomServiceQr";
import styles from "@/components/RoomServiceQr.module.css";
import { requireManagerOperationalAccess } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";

export default async function ManagerRoomServicePage() {
  const manager = await requireManagerOperationalAccess("manager");
  const rooms = await prisma.room.findMany({
    where: { outlet: { propertyId: manager.propertyId, type: "HOTEL" } },
    select: { id: true, number: true, displayName: true, roomServiceQrToken: true },
    orderBy: { number: "asc" },
  });

  return <main className="hotel-page">
    <header className="hotel-heading"><div><h1>Room QR Codes</h1>
      <p>Download a printable QR code for each room. Replacing a code disables its previous link.</p>
    </div></header>
    <section className="hotel-panel">
      <div className="table-scroll"><table className={styles.table}>
        <thead><tr><th scope="col">Room</th><th scope="col">QR code &amp; guest menu</th></tr></thead>
        <tbody>{rooms.map(room => <tr key={room.id}>
          <th scope="row">{room.displayName || room.number}</th>
          <td><RoomServiceQr roomId={room.id} roomNumber={room.number} qrToken={room.roomServiceQrToken} portal="manager"/></td>
        </tr>)}</tbody>
      </table></div>
      {!rooms.length && <p>No hotel rooms are configured.</p>}
    </section>
  </main>;
}
