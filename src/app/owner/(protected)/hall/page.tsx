import { CalendarDays, CircleDollarSign, CreditCard, Landmark, Users, WalletCards } from "lucide-react";
import { formatHallBookingWindow } from "@/lib/manager-hall-calendar";
import { getHallOverview } from "@/lib/hall";
import { NewHallBooking } from "@/components/HallBookingActions";
import { HallBookingRegister } from "@/components/HallBookingRegister";
import { hallClearancePercent } from "@/lib/property-services-policy";

const money = (minor: number) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(minor / 100);
export default async function HallPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const params = await searchParams;
  const selectedMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month ?? "") ? params.month! : new Date().toISOString().slice(0, 7);
  const data = await getHallOverview(selectedMonth);
  const monthDate = new Date(`${selectedMonth}-01T12:00:00Z`);
  const monthLabel = monthDate.toLocaleDateString("en-NG", { month: "long", year: "numeric", timeZone: "UTC" });
  const days = new Date(monthDate.getUTCFullYear(), monthDate.getUTCMonth() + 1, 0).getDate();
  const leading = monthDate.getUTCDay();
  const hall = data.halls[0];
  const now = Date.now();
  const nextBooking = data.bookings.find(booking => booking.status === "CONFIRMED" && Date.parse(booking.startsAt) >= now);
  return <main className="hall-page">
    <header className="hall-heading"><div><span>Events & facilities</span><h1>Hall Rentage</h1><p>Manage hall bookings, availability and payments.</p></div></header>
    {!data.connected && <div className="hall-banner">Database unavailable. Apply the hall-rentage migration and connect PostgreSQL to begin recording bookings.</div>}
    {data.connected && data.halls.length <= 1 && <section className="hall-panel hall-new-booking">
      <header><CalendarDays/><h2>New Hall Booking</h2></header>
      <NewHallBooking blocked={data.blocked}/>
      <p>A booking is confirmed once verified payments reach {hallClearancePercent() ?? 100}% of the agreed amount. A 24-hour hold is available while awaiting payment.</p>
    </section>}
    {data.connected && data.halls.length > 1 && <p className="hall-banner">Configure one active hotel hall to manage bookings.</p>}
    <section className="hall-kpis"><Kpi Icon={CalendarDays} label="Booked Events" value={String(data.bookedEvents)} note={`in ${monthLabel}`} tone="gold"/><Kpi Icon={CircleDollarSign} label="Booking Value" value={money(data.bookingValueMinor)} note={`in ${monthLabel}`} tone="green"/><Kpi Icon={CreditCard} label="Payments Received" value={money(data.receivedMinor)} note={`in ${monthLabel}`} tone="blue"/><Kpi Icon={WalletCards} label="Outstanding Balance" value={money(data.outstandingMinor)} note={`in ${monthLabel}`} tone="purple"/></section>
    <section className="hall-overview"><article className="hall-panel hall-calendar"><header><CalendarDays/><h2>{monthLabel}</h2><form><input type="month" name="month" defaultValue={selectedMonth}/><button>Go</button></form></header><div className="calendar-week"><b>Sun</b><b>Mon</b><b>Tue</b><b>Wed</b><b>Thu</b><b>Fri</b><b>Sat</b></div><div className="calendar-grid">{Array.from({length:leading},(_,index)=><span className="outside" key={`before-${index}`}/>) }{Array.from({length:days},(_,index)=>{const day=index+1;return <span className={data.bookedDays.includes(day)?"booked":""} key={day}>{day}{data.bookedDays.includes(day)&&<small style={{display:"block",fontSize:".65em"}}>Booked</small>}</span>})}</div></article><article className="hall-panel hall-detail"><header><Landmark/><h2>{hall?.name ?? "Hotel Hall"}</h2></header><div className="hall-photo"><Landmark/></div><p><Users/> Capacity: <b>{hall?.capacity ?? "Not specified"}</b></p><p><CircleDollarSign/> Daily rental rate: <b>{hall?.rentalRateMinor == null ? "Not specified" : money(hall.rentalRateMinor)}</b></p><div className="hall-next"><CalendarDays/><span><small>Next Event</small><b>{nextBooking?.eventName ?? "No upcoming booking"}</b>{nextBooking&&<em>{formatHallBookingWindow(nextBooking.startsAt,nextBooking.endsAt)}</em>}</span></div></article></section>
    {data.connected && <HallBookingRegister bookings={data.bookings} halls={data.halls} now={now}/>}
  </main>;
}
function Kpi({Icon,label,value,note,tone}:{Icon:typeof CalendarDays;label:string;value:string;note:string;tone:string}){return <article className={`hall-kpi ${tone}`}><Icon/><span><strong>{value}</strong><b>{label}</b><small>{note}</small></span></article>}
