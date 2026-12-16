import type { ManagerHallBooking } from "@/lib/manager-hall";
import { HallBookingActions, NewHallBooking } from "./HallBookingActions";

const currency = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" });

export function ManagerHallControls({ bookings, canManage }: { bookings: ManagerHallBooking[]; canManage: boolean }) {
  const activeBookings = bookings.filter(booking => ["ENQUIRY", "TENTATIVE", "CONFIRMED"].includes(booking.status));

  return (
    <section id="hall-booking-controls" className="mh-panel manager-property-controls">
      <header><h2>Booking control</h2></header>
      <p>Enquiries do not reserve the hall. Tentative holds reserve it for 24 hours. Confirmation requires verified payment clearance.</p>
      {canManage && <>
        <NewHallBooking owner={false} blocked={bookings.filter(booking => booking.blocksDates)}/>
        {activeBookings.map(booking => (
          <article className="mh-booking-record" key={booking.id}>
            <h3>{booking.reference} · {booking.eventName}</h3>
            <p>{booking.status[0] + booking.status.slice(1).toLowerCase()}</p>
            {booking.paidMinor !== null && booking.balanceMinor !== null && booking.bookingMinor !== null && <>
              <dl>
                <div><dt>Booking total</dt><dd>{currency.format(booking.bookingMinor / 100)}</dd></div>
                <div><dt>Amount paid</dt><dd>{currency.format(booking.paidMinor / 100)}</dd></div>
                <div><dt>Outstanding</dt><dd>{currency.format(booking.balanceMinor / 100)}</dd></div>
              </dl>
              <HallBookingActions
                booking={{ ...booking, balanceMinor: booking.balanceMinor }}
                owner={false}
                editable={{ ...booking, bookingMinor: booking.bookingMinor }}
              />
            </>}
          </article>
        ))}
      </>}
    </section>
  );
}
