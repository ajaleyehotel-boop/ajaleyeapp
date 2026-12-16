import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwnerFinancialAccess } from "@/lib/authorization";
import { roomServiceEmployee, stayPin } from "@/lib/guest-room-service";
import { prisma } from "@/lib/prisma";
import { RoomServiceQr } from "@/components/RoomServiceQr";
import styles from "@/components/RoomServiceQr.module.css";

const pagePath = "/owner/room-service";

async function assignRoomService(form: FormData) {
  "use server";
  const owner = await requireOwnerFinancialAccess();
  const reservationId = form.get("reservationId");
  const staffId = form.get("staffId");
  if (typeof reservationId !== "string" || typeof staffId !== "string") return;

  let updated = false;
  try {
    updated = await prisma.$transaction(async (tx) => {
      const stay = await tx.reservation.findFirst({
        where: { id: reservationId, status: "CHECKED_IN", actualCheckOutAt: null, room: { outlet: { propertyId: owner.propertyId, type: "HOTEL" } } },
        select: { room: { select: { outletId: true } } },
      });
      if (!stay) return false;
      if (staffId && !await tx.user.findFirst({
        where: { ...roomServiceEmployee, id: staffId, propertyId: owner.propertyId },
        select: { id: true },
      })) return false;
      const result = await tx.reservation.updateMany({
        where: { id: reservationId, status: "CHECKED_IN", actualCheckOutAt: null },
        data: { roomServiceStaffId: staffId || null },
      });
      return result.count === 1;
    }, { isolationLevel: "Serializable" });
  } catch {
    redirect(`${pagePath}?result=retry`);
  }
  revalidatePath(pagePath);
  redirect(`${pagePath}?result=${updated ? "saved" : "unavailable"}`);
}

export default async function OwnerRoomServicePage({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  const owner = await requireOwnerFinancialAccess();
  const { result } = await searchParams;
  const [rooms, staff] = await Promise.all([
    prisma.room.findMany({
      where: { outlet: { propertyId: owner.propertyId, type: "HOTEL" } },
      select: {
        id: true, number: true, displayName: true, outletId: true, roomServiceQrToken: true,
        reservations: {
          where: { status: "CHECKED_IN", actualCheckOutAt: null },
          take: 2,
          select: { id: true, roomServicePinNonce: true, roomServiceStaffId: true },
        },
      },
      orderBy: { number: "asc" },
    }),
    prisma.user.findMany({
      where: { ...roomServiceEmployee, propertyId: owner.propertyId },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const messages: Record<string, string> = {
    saved: "Room service access saved.",
    unavailable: "The stay or employee is no longer available. Check the current assignments.",
    retry: "Couldn’t save the assignment. Try again.",
  };

  return <main className="hotel-page">
    <header className="hotel-heading"><div><h1>Room QR Codes</h1>
      <p>Download one QR per room. Give the guest their four-digit room-service PIN at check-in.</p>
    </div></header>
    {result && messages[result] && <p role="status">{messages[result]}</p>}
    <section className="hotel-panel">
      <div className="table-scroll"><table className={styles.table}>
        <thead><tr><th scope="col">Room</th><th scope="col">QR code &amp; guest menu</th><th scope="col">Current stay access</th></tr></thead>
        <tbody>{rooms.map((room) => {
          const [stay] = room.reservations;
          const pin = stay ? stayPin(stay) : null;
          return <tr key={room.id}>
            <th scope="row">{room.displayName || room.number}</th>
            <td><RoomServiceQr roomId={room.id} roomNumber={room.number} qrToken={room.roomServiceQrToken} portal="owner" /></td>
            <td>{room.reservations.length > 1 ? "Resolve overlapping check-ins to enable ordering."
              : stay ? <form action={assignRoomService} className={styles.stay}>
                <input type="hidden" name="reservationId" value={stay.id} />
                <select name="staffId" aria-label={`Assigned employee for room ${room.number}`} defaultValue={stay.roomServiceStaffId ?? ""}>
                  <option value="">Ordering disabled</option>
                  {staff.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
                </select>{" "}
                <button type="submit">Save access</button>
                {pin && <p>Room-service PIN <code>{pin}</code></p>}
                {!staff.length && <p>Set up a PIN for an active non-kitchen employee.</p>}
              </form> : "No checked-in guest"}</td>
          </tr>;
        })}</tbody>
      </table></div>
      {!rooms.length && <p>Add hotel rooms to generate their QR codes.</p>}
    </section>
  </main>;
}
