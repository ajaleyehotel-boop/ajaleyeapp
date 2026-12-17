import { ManagementReservationPayment } from "@/components/ManagementReservationPayment";
import { ManagementReservationForm } from "@/components/ManagementReservationForm";
import Link from "next/link";
import { stayTimeLabel } from "@/lib/stay-time-label";
import { BedDouble, CalendarDays, DoorOpen, Download, Printer, LogIn, LogOut, Search, Users } from "lucide-react";
import { ReservationPeriodFields } from "@/components/ReservationPeriodFields";
import { reservationDateFilter } from "@/lib/reservation-dates";
import { getReservationsOverview } from "@/lib/reservations";
import "./lodger-register-download.css";

const money = (minor: number) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 2 }).format(minor / 100);
const date = (value: string) => new Date(value).toLocaleDateString("en-NG", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Africa/Lagos" });
const statusLabel = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());

export async function ReservationsOverview({ searchParams, portal }: { searchParams: Promise<Record<string, string | string[] | undefined>>; portal: "owner" | "manager" }) {
  const raw = await searchParams;
  const value = (key: string) => typeof raw[key] === "string" ? raw[key] : undefined;
  const params = { q: value("q"), status: value("status"), roomType: value("roomType"), period: value("period"), date: value("date"), from: value("from"), to: value("to"), year: value("year") };
  const selected = reservationDateFilter(params);
  const url = `/${portal}/reservations`;
  const pageHref = (page: number) => {
    const query = new URLSearchParams();
    for (const [key, filter] of Object.entries(params)) if (filter) query.set(key, filter);
    if (page > 1) query.set("page", String(page));
    return query.size ? `${url}?${query}` : url;
  };
  const exportQuery = new URLSearchParams({ portal });
  for (const [key, filter] of Object.entries(params)) {
    if (filter && (key !== "status" || filter === "CHECKED_OUT")) exportQuery.set(key, filter);
  }
  const downloadHref = `/api/management/lodger-register?${exportQuery}`;
  const page = Number(value("page"));
  const data = await getReservationsOverview({ ...params, page: Number.isSafeInteger(page) ? page : 1 }, portal);
  return <main className="reservations-page">
    <header className="reservations-heading"><div><span>Hotel operations</span><h1>Guests & Reservations</h1><p>Monitor reservations, track guest movements and manage room occupancy.</p></div></header>
    <ManagementReservationForm/>
    {!data.connected && <div className="reservations-banner">Database unavailable. Connect PostgreSQL to begin recording reservations.</div>}
    <section className="reservations-kpis"><Kpi Icon={BedDouble} label="In-house Guests" value={`${data.inHouse}`} note="Currently checked in" tone="gold"/><Kpi Icon={LogIn} label="Arrivals Today" value={`${data.arrivals}`} note="Scheduled check-ins" tone="green"/><Kpi Icon={LogOut} label="Departures Today" value={`${data.departures}`} note="Scheduled check-outs" tone="purple"/><Kpi Icon={DoorOpen} label="Occupancy Rate" value={`${data.occupancyPercent}%`} note="Occupied serviceable rooms" tone="blue"/></section>
    <form className="reservations-filters reservation-calendar-filters" action={url} method="get">
      <ReservationPeriodFields key={pageHref(1)} period={selected.period} date={selected.date} from={params.from} to={params.to} year={params.year}/>
      <label className="reservation-search"><Search aria-hidden="true"/><input aria-label="Search reservations" name="q" defaultValue={params.q ?? ""} placeholder="Search guest, reservation ID, phone or room…"/></label>
      <select name="status" aria-label="Reservation status" defaultValue={params.status ?? ""}><option value="">All Statuses</option><option value="PENDING">Pending</option><option value="CONFIRMED">Confirmed</option><option value="CHECKED_OUT">Checked Out</option><option value="CANCELLED">Cancelled</option><option value="NO_SHOW">No Show</option></select>
      <select name="roomType" aria-label="Room type" defaultValue={params.roomType ?? ""}><option value="">All Room Types</option>{data.roomTypes.map((type)=><option value={type.id} key={type.id}>{type.name}</option>)}</select>
      <button type="submit">Apply</button>
    </form>
    <section className="reservations-panel lodger-register-download">
      <header><h2>Lodger Register</h2></header>
      <div>
        <p>Export checked-in and checked-out stays using the applied date, room type and search filters. Selecting Checked Out limits the export to departures.</p>
        <nav aria-label="Lodger register export">
          <a href={downloadHref}><Download size={17}/> Download CSV</a>
          <a href={`${downloadHref}&format=print`} target="_blank" rel="noreferrer"><Printer size={17}/> Print view</a>
        </nav>
      </div>
    </section>
    <section className="reservations-panel reservations-table"><header><CalendarDays/><h2>Reservations ({data.total} Results)</h2></header><div className="table-scroll"><table><thead><tr><th>#</th><th>Reservation ID</th><th>Guest</th><th>Room</th><th>Check-in</th><th>Checkout</th><th>Overstay charge</th><th>Status</th><th>Recorded Charges</th><th>Lodging paid</th><th>Lodging balance</th></tr></thead><tbody>{data.reservations.map((reservation,index)=><tr key={reservation.id}><td>{data.pageOffset+index+1}</td><td><b>{reservation.reference}</b></td><td>{reservation.guest}<small>{reservation.phone ?? "No phone recorded"}</small></td><td>{reservation.room} ({reservation.roomType})</td><td>{date(reservation.checkIn)}</td><td>{reservation.actualCheckOut ? <><time dateTime={reservation.actualCheckOut}>{stayTimeLabel(reservation.actualCheckOut)}</time><small>Scheduled {stayTimeLabel(reservation.checkOut)}</small></> : reservation.status==="CHECKED_OUT" ? <>Time unavailable<small>Scheduled {stayTimeLabel(reservation.checkOut)}</small></> : <small>Scheduled {stayTimeLabel(reservation.checkOut)}</small>}</td><td>{reservation.lateCheckoutCharge ? <>{money(reservation.lateCheckoutCharge.chargedMinor)}{reservation.lateCheckoutCharge.rate&&<small>{reservation.lateCheckoutCharge.rate}% of nightly rate</small>}{reservation.lateCheckoutCharge.balanceMinor>0&&<small>{money(reservation.lateCheckoutCharge.balanceMinor)} owing</small>}</> : "—"}</td><td><span className={`reservation-status ${reservation.status.toLowerCase()}`}>{statusLabel(reservation.status)}</span></td><td>{money(reservation.chargesMinor)}</td><td>{money(reservation.lodgingPaidMinor)}</td><td>{reservation.lodgingDueMinor>0?money(reservation.lodgingDueMinor):"—"}{reservation.lodgingDueMinor>0&&["PENDING","CONFIRMED"].includes(reservation.status)&&<ManagementReservationPayment reservationId={reservation.id} balance={reservation.lodgingDueMinor}/>}</td></tr>)}</tbody></table></div>{!data.reservations.length&&<Empty text="No reservations match these filters."/>}
      {data.pages>1&&<nav className="reservation-date-presets reservation-pages" aria-label="Reservation pages">
        {data.page>1&&<Link href={pageHref(data.page-1)}>Previous</Link>}
        <span>Page {data.page} of {data.pages}</span>
        {data.page<data.pages&&<Link href={pageHref(data.page+1)}>Next</Link>}
      </nav>}
    </section>
    <section className="reservations-bottom"><article className="reservations-panel"><header><DoorOpen/><h2>Occupancy by Room Type</h2></header>{data.occupancy.length?<div className="occupancy-list">{data.occupancy.map((row)=><div key={row.name}><span>{row.name}</span><b>{row.total}</b><strong>{row.occupied} occupied</strong><small>{row.available} available</small><i><em style={{width:`${row.percentage}%`}}/></i><mark>{row.percentage}%</mark></div>)}</div>:<Empty text="No room types have been configured."/>}</article><article className="reservations-panel"><header><Users/><h2>Today’s Guest Movements</h2></header><div className="guest-movements"><div><LogIn/><span><b>Arrivals</b><small>Guests checking in today</small></span><strong>{data.arrivals}</strong></div><div><LogOut/><span><b>Departures</b><small>Guests checking out today</small></span><strong>{data.departures}</strong></div><div><BedDouble/><span><b>Currently In-house</b><small>Guests currently staying</small></span><strong>{data.inHouse}</strong></div></div></article></section>
  </main>;
}
function Kpi({Icon,label,value,note,tone}:{Icon:typeof BedDouble;label:string;value:string;note:string;tone:string}){return <article className={`reservations-kpi ${tone}`}><Icon/><span><small>{label}</small><strong>{value}</strong><b>{note}</b></span></article>}
function Empty({text}:{text:string}){return <div className="reservations-empty"><CalendarDays/><span>{text}</span></div>}
