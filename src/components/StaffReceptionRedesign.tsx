"use client";

import { PersonNameInput } from "@/components/PersonNameInput";
import { staffPaymentLabels, staffPaymentMethods, type StaffPaymentMethod } from "@/lib/staff-payment-method";
import { ReservationDepositFields } from "@/components/ReservationDepositFields";
import { readReservationDeposits } from "@/lib/reservation-deposits";
import Link from "next/link";
import { useRef,useState,type TouchEvent } from "react";
import { useRouter } from "next/navigation";
import { BedDouble, Bell, CalendarDays, ChevronRight, ClipboardList, CreditCard, Eye, Info, LogIn, LogOut, Phone, Search, UserRound, Utensils, WashingMachine, X } from "lucide-react";
import { StaffServiceVerification } from "@/components/StaffServiceVerification";
import { stayTimeLabel } from "@/lib/stay-time-label";
import { orderDateKey } from "@/lib/staff-order-view";
import { hotelRoomTypes, roomDisplayLabel } from "@/lib/hotel-room-types";
import type { ReceptionData } from "@/lib/staff-redesign";
import { Badge,Empty,Metric,Panel,useLiveStaff } from "@/components/StaffRedesignUI";
import "@/app/staff/reception-reference.css";

const money=(minor:number)=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:2}).format(minor/100);
const date=(value:string)=>new Date(value).toLocaleDateString("en-GB",{day:"2-digit",month:"2-digit",year:"numeric",timeZone:"Africa/Lagos"});
const status=(value:string)=>({CHECKED_IN:"In House",CHECKED_OUT:"Checked Out",CONFIRMED:"Confirmed",PENDING:"Pending",CANCELLED:"Cancelled"}[value]??value.replaceAll("_"," "));
const tone=(value:string)=>value==="AVAILABLE"||value==="CHECKED_IN"?"green":value==="OCCUPIED"||value==="CANCELLED"?"red":value==="CLEANING"?"purple":"gold";
type Props={data:ReceptionData};
type Stay=ReceptionData["reservations"][number];
const roomPageSize=5;
function PaymentFields({nights,rate,fee,billed,balance,chargeLabel="Late checkout due",allowPartial=false}:{
 nights:number;rate:number;fee?:number;billed?:number;balance?:number;chargeLabel?:string;allowPartial?:boolean;
}){
 const[method,setMethod]=useState<StaffPaymentMethod>("CASH");
 const total=billed??fee??nights*rate;
 const due=balance??total;
 return <>
  <p className="rc-form-wide">{total>0?(fee===undefined?balance===undefined?`${nights} night(s) at ${money(rate)} · Total due ${money(total)}`:`Lodging total ${money(total)} · Balance due ${money(due)}`:`${chargeLabel} ${money(total)}`):"Choose valid stay dates and a room with a nightly rate."}</p>
  <input type="hidden" name="expectedTotalMinor" value={total}/>
  {allowPartial&&<label>Amount received (₦)<input name="amountNaira" type="number" min="0.01" max={(due/100).toFixed(2)} step="0.01" required/>
   <small>Enter the full amount or a part payment. Any balance stays on the guest’s bill.</small>
  </label>}
  {fee===undefined&&<label>Lodgers<input name="lodgers" type="number" min="1" max="100" step="1" defaultValue="1" required/></label>}
  <label>Payment method<select name="method" value={method} onChange={event=>setMethod(event.target.value as typeof method)}>
   {staffPaymentMethods.map(value=><option key={value} value={value}>{staffPaymentLabels[value]}</option>)}
  </select></label>
  {method==="POS_CARD"&&<label>Terminal transaction reference (optional)<input name="cardReference" minLength={4} maxLength={80} pattern="[A-Za-z0-9\-]+"/></label>}
  {method==="BANK_TRANSFER"&&<label>Bank transfer reference (optional)<input name="transferReference" maxLength={100}/></label>}
  <label className="rc-form-wide"><span><input name="confirmed" type="checkbox" required/> {method==="BANK_TRANSFER"?"I verified this payment in the hotel bank account":"I confirm this amount was received"}</span></label>
 </>;
}

const isUpcoming=(status:string)=>["PENDING","CONFIRMED"].includes(status);

export function StaffReceptionRedesign({data}:Props){
 useLiveStaff();const router=useRouter();
 const[pending,setPending]=useState<Record<string,unknown>|null>(null);
 const[actionError,setActionError]=useState("");
 const [shownPin,setShownPin]=useState<{reservationId:string;pin:string}|null>(null);
 const[tab,setTab]=useState("Rooms");const[detail,setDetail]=useState("Bill Summary");const[search,setSearch]=useState("");const[filter,setFilter]=useState("");const[selected,setSelected]=useState(data.reservations[0]?.id??"");const[selectedRoom,setSelectedRoom]=useState(data.rooms[0]?.id??"");
 const[dialog,setDialog]=useState<"create"|"walk-in"|"pay-check-in"|"extend"|"late-checkout"|"checkout-credit"|"room-payment"|"assign"|"debt"|"cancel"|"bill"|"check-in-picker"|"check-out-picker"|null>(null);const[message,setMessage]=useState("");const[busy,setBusy]=useState(false);
 const[pickerSearch,setPickerSearch]=useState("");
 const[roomType,setRoomType]=useState("");
 const[roomPage,setRoomPage]=useState(0);
 const touchStart=useRef<{x:number;y:number}|null>(null);
 const filteredRooms=data.rooms.filter(entry=>!roomType||entry.type===roomType);
 const pages=Math.max(1,Math.ceil(filteredRooms.length/roomPageSize));
 const activePage=Math.min(roomPage,pages-1);
 const firstRoom=activePage*roomPageSize;
 const displayedRooms=filteredRooms.slice(firstRoom,firstRoom+roomPageSize);
 const activeRoomId=displayedRooms.some(entry=>entry.id===selectedRoom)?selectedRoom:displayedRooms[0]?.id;
 const [selectedBookingRooms,setSelectedBookingRooms]=useState<string[]>([]);
 const [walkInRoomId,setWalkInRoomId]=useState("");
 const reservationRows=data.reservations.filter(booking=>booking.status!=="CHECKED_IN");
 const bookingForm=dialog==="create"||dialog==="walk-in";
 const picking=dialog==="check-in-picker"||dialog==="check-out-picker";
 const roomBookings=data.reservations.filter(booking=>booking.roomId===activeRoomId&&(booking.status==="CHECKED_IN"||isUpcoming(booking.status)));
 const r=tab==="Rooms"
  ? roomBookings.find(booking=>booking.id===selected)??roomBookings.find(booking=>booking.status==="CHECKED_IN")??[...roomBookings].sort((a,b)=>a.checkIn.localeCompare(b.checkIn))[0]
  : reservationRows.find(booking=>booking.id===selected)??reservationRows[0];
 const room=data.rooms.find(entry=>entry.id===(tab==="Rooms"?activeRoomId:r?.roomId));
 const today=orderDateKey(new Date().toISOString());
 const[arrivalDate,setArrivalDate]=useState("");
 const[nights,setNights]=useState("1");
 const[additionalNights,setAdditionalNights]=useState("1");
 const checkInDate=dialog==="walk-in"?today:arrivalDate||today;
 const count=Number(nights);
 const validNights=Number.isInteger(count)&&count>=1&&count<=365;
 const departureDate=validNights&&checkInDate?new Date(Date.parse(checkInDate)+count*86_400_000).toISOString().slice(0,10):"";
 const roomOptions=data.rooms.filter(entry=>entry.status!=="OUT_OF_SERVICE");
 const chosenBookingRooms=roomOptions.filter(entry=>selectedBookingRooms.includes(entry.id));
 const isRoomBooked=(id:string)=>Boolean(departureDate)&&data.reservations.some(booking=>booking.roomId===id&&
  (isUpcoming(booking.status)||booking.status==="CHECKED_IN")&&
  Date.parse(booking.checkIn)<Date.parse(departureDate+"T12:00:00+01:00")&&
  Date.parse(booking.checkOut)>Date.parse(checkInDate+"T14:00:00+01:00"));
 const bookingUnavailable=chosenBookingRooms.some(entry=>entry.status==="OCCUPIED"||isRoomBooked(entry.id));
 const reservationTotal=chosenBookingRooms.reduce((sum,entry)=>sum+entry.rateMinor,0)*(validNights?count:0);
 const refundMinor=r?.refundPayments.reduce((sum,payment)=>sum+payment.amountMinor,0)??0;
 const refundReferenceRequired=r?.refundPayments.some(payment=>payment.method!=="CASH")??false;
 function openReservation(initialRoom?: string) {
  setArrivalDate(today);
  setNights("1");
  setSelectedBookingRooms(initialRoom?[initialRoom]:[]);
  setDialog("create");
 }
 const extensionCount=Number(additionalNights);
 const roomsById=new Map(data.rooms.map(entry=>[entry.id,entry]));
 const checkInStays=data.reservations.filter(booking=>isUpcoming(booking.status)&&
  ["AVAILABLE","RESERVED"].includes(roomsById.get(booking.roomId)?.status??"")&&
  orderDateKey(booking.checkIn)<=today&&today<orderDateKey(booking.checkOut));
 const inHouseStays=data.reservations.filter(booking=>booking.status==="CHECKED_IN");
 const canCheckIn=r&&checkInStays.some(booking=>booking.id===r.id);
 const pickerMatches=(value:string)=>value.toLowerCase().includes(pickerSearch.trim().toLowerCase());
 const pickerStays=(dialog==="check-in-picker"?checkInStays:inHouseStays)
   .filter(booking=>pickerMatches(`${booking.guest} ${booking.room} ${booking.reference}`));
 const walkInRooms=data.rooms.filter(entry=>entry.status==="AVAILABLE"&&entry.rateMinor>0&&!isRoomBooked(entry.id));
 const walkInRoom=walkInRooms.find(entry=>entry.id===walkInRoomId);
 const[chargeId,setChargeId]=useState("");
 const dialogTitle=dialog==="checkout-credit"?"Outstanding Guest Bill":dialog==="room-payment"?"Record Payment":dialog==="check-in-picker"?"Check In a Reservation":dialog==="check-out-picker"?"Check Out":dialog==="walk-in"?"Check In a New Guest":dialog==="pay-check-in"?"Record Payment & Check In":dialog==="extend"?"Extend Stay":dialog==="late-checkout"?"Pay Late Fee & Check Out":dialog==="create"?"Reserve Rooms":dialog==="debt"?"Record Outstanding Balance":dialog==="assign"?"Change Room":dialog==="cancel"?(refundMinor>0?"Cancel & Refund":"Cancel Reservation"):"Recorded Bill";
 function swipeRooms(event:TouchEvent){
  const start=touchStart.current;
  const end=event.changedTouches[0];
  touchStart.current=null;
  if(!start||!end)return;
  const horizontal=end.clientX-start.x;
  if(Math.abs(horizontal)>55&&Math.abs(horizontal)>Math.abs(end.clientY-start.y)*1.4){
   setRoomPage(Math.min(pages-1,Math.max(0,activePage+(horizontal<0?1:-1))));
  }
 }
 const lodgingDue=r?Math.max(0,(r.lodgingBilledMinor||r.lodgingNights*r.nightlyRateMinor)-r.lodgingPaidMinor):0;
 const due=r?.checkoutBalanceMinor??0;
 const selectedCharge=r?.roomCharges.find(charge=>charge.id===chargeId);
 const visible=reservationRows.filter(x=>(!filter||x.status===filter)&&`${x.reference} ${x.guest} ${x.room}`.toLowerCase().includes(search.toLowerCase()));
 const arrivals=data.reservations.filter(x=>x.arriving&&!['CANCELLED','CHECKED_OUT'].includes(x.status)).length;
 const departures=data.reservations.filter(x=>x.departing&&x.status==="CHECKED_IN").length;
 function showRoom(id:string,stayId=""){
  setRoomType("");
  setSelectedRoom(id);
  setSelected(stayId);
  setRoomPage(Math.max(0,Math.floor(data.rooms.findIndex(entry=>entry.id===id)/roomPageSize)));
  setTab("Rooms");
 }
 function checkInStay(booking:Stay){
  showRoom(booking.roomId,booking.id);
  if(booking.lodgingPaidMinor>0){
   setDialog(null);
   send({action:"CHECK_IN",reservationId:booking.id});
  }else setDialog("pay-check-in");
 }
 function checkOutStay(booking:Stay){
  showRoom(booking.roomId,booking.id);
  if(booking.checkoutBalanceMinor>0){setDetail("Room Purchases");setDialog("checkout-credit");}
  else if(booking.lateCheckoutMinor>0)setDialog("late-checkout");
  else{
   setDialog(null);
   send({action:"CHECK_OUT",reservationId:booking.id});
  }
 }
 function openWalkIn(initialRoomId=""){
  setWalkInRoomId(initialRoomId);
  setNights("1");
  setDialog("walk-in");
 }
 function openPicker(action:"check-in-picker"|"check-out-picker"){
  setPickerSearch("");
  setDialog(action);
 }
 function send(body:Record<string,unknown>){
  setMessage("");setActionError("");setPending(body);
 }
 async function save(body:Record<string,unknown>,proof:{token:string;deviceId:string}){
  setBusy(true);setActionError("");
  try{
   const response=await fetch("/api/staff/reception",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...body,verificationToken:proof.token,deviceId:proof.deviceId})});
   const result=await response.json();
   if(!response.ok)throw Error(result.error);
   if(body.action==="CREATE"&&result.id){
    setSelected(result.id);setSelectedRoom(result.roomId??String(body.roomId));setFilter("");setSearch("");
    if(!body.checkInNow)setTab("Reservations");
   }
   if(body.action==="ASSIGN_ROOM"){setSelectedRoom(String(body.roomId));setTab("Reservations");}
   if(result.roomServicePin){
    const reservationId=result.reservationId??result.id;
    setShownPin({reservationId,pin:result.roomServicePin});
    if(body.action!=="SHOW_ROOM_PIN"){
     const index=data.rooms.findIndex(entry=>entry.id===result.roomId);
     setSelected(reservationId);setSelectedRoom(result.roomId);setRoomType("");
     setRoomPage(index<0?0:Math.floor(index/roomPageSize));setTab("Rooms");
    }
   }
   if(["CHECK_OUT","PAY_LATE_CHECKOUT","CHECK_OUT_ON_CREDIT"].includes(String(body.action))){
    setShownPin(null);
    setTab("Reservations");
    setSelected(String(body.reservationId));
    setDetail(body.action==="CHECK_OUT_ON_CREDIT"?"Room Purchases":"Bill Summary");
   }
   const checkedIn=body.checkInNow||body.action==="CHECK_IN";
   const savedMessage=body.action==="SHOW_ROOM_PIN"?"":checkedIn
    ? result.remainingMinor>0?`Guest checked in. Lodging balance: ${money(result.remainingMinor)}.`
      : body.checkInNow?"Payment recorded. Guest checked in.":"Guest checked in."
    :body.action==="PAY_LODGING"?(result.remainingMinor>0?`Part payment recorded. ${money(result.remainingMinor)} remaining.`:"Lodging payment recorded in full.")
    :body.action==="OUTSTANDING"?"Outstanding balance submitted for management review."
    :["CHECK_OUT","PAY_LATE_CHECKOUT","CHECK_OUT_ON_CREDIT"].includes(String(body.action))?(body.action==="CHECK_OUT_ON_CREDIT"?"Balance registered under Debtors. Guest checked out.":"Guest checked out."):body.action==="PAY_ROOM_CHARGE"?"Payment recorded.":body.action==="EXTEND_STAY"?"Payment recorded. Stay extended."
    :body.action==="ASSIGN_ROOM"?"Room assignment saved."
    :body.action==="CANCEL"?(result.refundMinor>0?`Reservation cancelled. Refund of ${money(result.refundMinor)} recorded.`:"Reservation cancelled.")
    :body.action==="CREATE"?(result.roomCount>1?`Reservations saved for ${result.roomCount} rooms.`:"Reservation saved."):"Reservation update recorded.";
   const suppliesMessage = result.missingSupplies?.length ? ` Supplies pending: ${result.missingSupplies.join(", ")}.` : "";
   setMessage(savedMessage + suppliesMessage);
   setPending(null);setDialog(null);router.refresh();
  }catch(error){setActionError(error instanceof Error?error.message:"Unable to save. Please retry.");router.refresh()}
  finally{setBusy(false)}
 }
 const bill=<><div className="rc-bill-items">{r?.billItems?.length?r.billItems.map(item=><div className="rc-bill-item" key={item.id}><span className="rc-bill-icon"><ClipboardList/></span><span><b>{item.name}</b><small>{item.quantity} × item · {item.reference}</small></span><strong>{money(item.totalMinor)}</strong></div>):<Empty title="No posted charges" detail="Posted accommodation and service charges will appear here."/>}</div><div className="rc-bill-total"><span>Total Charges</span><b>{money(r?.chargesMinor??0)}</b></div><div className="rc-bill-total paid"><span>Amount Paid</span><b>{money(r?.paidMinor??0)}</b></div><div className={`rc-bill-total ${due>0?"outstanding":""}`}><span>Outstanding Balance</span><b>{money(due)}</b></div><p className="rc-bill-note">Posted charges only. Room rates are not automatically treated as billed revenue.</p></>;
 const purchases=<div className="rc-bill-items">
  {r?.roomCharges.length?r.roomCharges.map(charge=><div className="rc-bill-item rc-room-purchase" key={charge.id}>
   <span className="rc-bill-icon"><ClipboardList/></span>
   <span><b>{charge.items.join(", ")||"Room purchase"}</b><small>{charge.reference} · {charge.source}</small>
    <small>Charged {money(charge.totalMinor)} · Paid {money(charge.paidMinor)}</small>
    <small>{charge.balanceMinor>0?`${money(charge.balanceMinor)} owing${charge.registeredDebt?" · Registered under Debtors":""}`:"Settled"}</small>
   </span>
   {charge.balanceMinor>0&&((r.status==="CHECKED_IN"&&!charge.lodging)||(r.status==="CHECKED_OUT"&&charge.registeredDebt))&&
    <button type="button" onClick={()=>{setChargeId(charge.id);setDialog("room-payment");}}>Record payment</button>}
  </div>):<Empty title="No room purchases" detail="Orders linked to this guest’s stay will appear here."/>}
 </div>;
 const isLodgingBalancePayment=(r?.lodgingPaidMinor??0)>0;
 const lodgingPayment=r&&(isUpcoming(r.status)||r.status==="CHECKED_IN")&&lodgingDue>0
  ? <details className="rc-lodging-payment"><summary>{isLodgingBalancePayment?"Payment of Outstanding Balance":"Record Lodging Payment"}</summary>
    <form key={`${r.id}:${lodgingDue}`} className="rc-form-grid" onSubmit={event=>{
      event.preventDefault();
      void send({action:"PAY_LODGING",reservationId:r.id,...Object.fromEntries(new FormData(event.currentTarget))});
    }}>
      <PaymentFields nights={r.lodgingNights} rate={r.nightlyRateMinor} billed={r.lodgingBilledMinor||undefined} balance={lodgingDue} allowPartial/>
      <button className="r7-gold" disabled={busy}>{isLodgingBalancePayment?"Record Balance Payment":"Record Payment"}</button>
    </form>
  </details>:null;
 const roomActions=<div className="rc-room-actions">
  {tab==="Rooms"&&room?.status==="AVAILABLE"&&<button disabled={busy} onClick={()=>openReservation(room.id)}><CalendarDays/>Reserve Room</button>}
  {tab==="Reservations"&&r&&isUpcoming(r.status)&&<button disabled={busy} onClick={()=>setDialog("assign")}><UserRound/>Change Room</button>}
  {(canCheckIn||(tab==="Rooms"&&room?.status==="AVAILABLE"&&r?.status!=="CHECKED_IN"))&&<button className="rc-check-in" disabled={busy} onClick={()=>{
   if(canCheckIn)checkInStay(r);
   else openWalkIn(room?.id);
  }}><LogIn/>{canCheckIn&&r.lodgingPaidMinor<=0?"Pay & Check In":"Check In"}</button>}
  {r?.status==="CHECKED_IN"&&<><button className="rc-check-out" disabled={busy} onClick={()=>checkOutStay(r)}><LogOut/>{due===0&&r.lateCheckoutMinor>0?"Pay Late Fee & Check Out":"Check Out"}</button><button disabled={busy} onClick={()=>{setAdditionalNights("1");setDialog("extend")}}><CalendarDays/>Extend Stay</button><Link href="/staff/orders/new"><Utensils/>Room Food</Link></>}
  {r&&isUpcoming(r.status)&&<button type="button" className="rc-cancel" disabled={busy} onClick={()=>setDialog("cancel")}><CalendarDays/>{refundMinor>0?"Cancel & Refund":"Cancel Booking"}</button>}
  {r&&<button className="rc-view-bill" onClick={()=>setDialog("bill")}><Eye/>View Bill</button>}
 </div>;
 return <div className="rc-reception">
  <div className="rc-mobile-title"><BedDouble/><h2>Reception / Rooms</h2></div>
  <section className="rc-reception-actions" aria-label="Reception actions">
   <button type="button" className="r7-gold" disabled={busy} onClick={()=>openReservation()}><CalendarDays/>Make Reservation</button>
   <button type="button" className="rc-check-in" disabled={busy} onClick={()=>openWalkIn()}><LogIn/>Check In</button>
   <button type="button" className="rc-check-in" disabled={busy} onClick={()=>openPicker("check-in-picker")}><CalendarDays/>Check In a Reservation</button>
   <button type="button" className="rc-check-out" disabled={busy} onClick={()=>openPicker("check-out-picker")}><LogOut/>Check Out</button>
  </section>
  <div className="r7-metrics seven rc-metrics"><Metric label="Arrivals" value={arrivals} detail="Today" icon="arrow-left" tone="green"/><Metric label="Departures" value={departures} detail="Today" icon="logout" tone="orange"/><Metric label="In House" value={data.reservations.filter(x=>x.status==="CHECKED_IN").length} detail="Current guests" icon="room" tone="blue"/><Metric label="Available Rooms" value={data.rooms.filter(x=>x.status==="AVAILABLE").length} detail="Ready for check-in" icon="room"/><Metric label="Occupied Rooms" value={data.rooms.filter(x=>x.status==="OCCUPIED").length} detail="Currently occupied" icon="room" tone="red"/><Metric label="Cleaning" value={data.rooms.filter(x=>x.status==="CLEANING").length} detail="Being prepared" icon="refresh" tone="purple"/><Metric label="Payments Pending" value={data.reservations.filter(x=>(isUpcoming(x.status)||x.status==="CHECKED_IN")&&(!x.lodgingPaid||x.chargesMinor>x.paidMinor)).length} detail="Lodging or bills due" icon="card" tone="blue"/></div>
  <div className="rc-toolbar"><nav aria-label="Reception views">{[["Rooms",BedDouble],["Reservations",CalendarDays],["Guest Services",Bell]].map(([label,Icon])=>{const TitleIcon=Icon as typeof CalendarDays;return <button key={String(label)} className={tab===label?"active":""} onClick={()=>setTab(String(label))}><TitleIcon/><span>{String(label)}</span><small>{label==="Reservations"?reservationRows.length:label==="Rooms"?data.rooms.length:""}</small><ChevronRight className="rc-mobile-chevron"/></button>})}</nav><Link className="r7-gold rc-room-orders-link" href="/staff/orders#room-order-queue"><Bell size={16}/> Pending Room Orders</Link></div>
  {message&&<p className="r7-notice" role="status">{message}</p>}
  <div className="rc-workspace">
   {tab==="Reservations"?<Panel title={`Reservations (${reservationRows.length})`} action={<button type="button" disabled={busy} onClick={()=>openReservation()}>Reserve Rooms</button>}><div className="rc-reservation-filters"><label><Search size={14}/><input aria-label="Search reservations" placeholder="Search guest, reservation no. or room…" value={search} onChange={e=>setSearch(e.target.value)}/></label><select aria-label="Reservation status" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All Status</option>{["PENDING","CONFIRMED","CHECKED_OUT","CANCELLED"].map(s=><option key={s} value={s}>{status(s)}</option>)}</select></div><div className="rc-reservations">{visible.map(x=><button key={x.id} onClick={()=>{setSelected(x.id);setSelectedRoom(x.roomId);setDetail("Bill Summary")}} className={`rc-reservation ${r?.id===x.id?"selected":""}`}><div><span><b>{x.reference}</b><Badge tone={tone(x.status)}>{status(x.status)}</Badge></span><h3>{x.guest}</h3><Badge tone={x.lodgingPaid?"green":x.lodgingRefundedMinor>0?"blue":"gold"}>{x.lodgingRefundedMinor>0?`Refunded ${money(x.lodgingRefundedMinor)}`:x.lodgingPaid?"Lodging paid":x.status==="CANCELLED"?"No payment":x.lodgingPaidMinor>0?`Part paid ${money(x.lodgingPaidMinor)}`:"Lodging unpaid"}</Badge><small><Phone size={11}/>{x.phone??"No contact recorded"}</small></div><div><strong>Room {x.room}</strong><small>Check-in: {date(x.checkIn)}</small><small>{x.actualCheckOut? `Checked out: ${stayTimeLabel(x.actualCheckOut)}`:x.status==="CHECKED_OUT"?"Departure time unavailable":`Scheduled checkout: ${stayTimeLabel(x.checkOut)}`}</small></div><ChevronRight size={14}/></button>)}{!visible.length&&<Empty title={reservationRows.length?"No matching reservations":"No reservations yet"} detail="Reservations recorded for the hotel will appear here."/>}</div></Panel>:tab==="Rooms"?<Panel title={`Rooms (${filteredRooms.length})`}>
   <label className="rc-room-filter">Room type<select value={roomType} onChange={event=>{setRoomType(event.target.value);setRoomPage(0);setSelectedRoom("");setSelected("");}}>
    <option value="">All room types</option>
    {[...new Set([...hotelRoomTypes.map(type=>type.name),...data.rooms.map(room=>room.type)])].map(type=><option key={type}>{type}</option>)}
   </select></label>
   <div className="rc-room-list" onTouchStart={event=>{const touch=event.touches[0];touchStart.current=event.touches.length===1&&touch?{x:touch.clientX,y:touch.clientY}:null}}
    onTouchEnd={swipeRooms} onTouchCancel={()=>{touchStart.current=null}}>
    {displayedRooms.map(entry=><button key={entry.id} className={room?.id===entry.id?"selected":""} aria-pressed={room?.id===entry.id}
     onClick={()=>{setSelectedRoom(entry.id);setSelected("");}}>
     <BedDouble/><span><b>{roomDisplayLabel(entry.number,entry.displayName)}</b><small>{entry.type} · {money(entry.rateMinor)} / night</small></span>
     <Badge tone={tone(entry.status)}>{entry.status.replaceAll("_"," ")}</Badge>
    </button>)}
   </div>
   {filteredRooms.length===0&&<Empty title="No rooms in this category"/>}
   {pages>1&&<nav className="rc-room-pagination" aria-label="Room pages">
    <button type="button" onClick={()=>setRoomPage(activePage-1)} disabled={activePage===0}>Previous</button>
    <span role="status">{firstRoom+1}–{firstRoom+displayedRooms.length} of {filteredRooms.length}</span>
    <button type="button" onClick={()=>setRoomPage(activePage+1)} disabled={activePage+1>=pages}>Next</button>
   </nav>}
</Panel>:<Panel title="Guest Services"><div className="rc-services"><Link href="/staff/orders/new"><Utensils/>Room Food → Kitchen<ChevronRight/></Link><button disabled><WashingMachine/>Laundry — not connected</button><button disabled><Bell/>Guest requests — not connected</button><button disabled><CreditCard/>Room charges — separate payment verification required</button></div><p className="rc-bill-note">Food orders require individual staff verification. No guest requests or laundry records are fabricated.</p></Panel>}
   <Panel title="Guest Details & Stay">{tab==="Rooms"&&roomBookings.length>1&&<label>Reservation for this room<select value={r?.id??""} onChange={event=>setSelected(event.target.value)}>{roomBookings.map(booking=><option key={booking.id} value={booking.id}>{booking.guest} · {date(booking.checkIn)} · {status(booking.status)}</option>)}</select></label>}{r?<><div className="rc-guest"><span className="r7-avatar large"><UserRound/></span><div><span><b>{r.reference}</b><Badge tone={tone(r.status)}>{status(r.status)}</Badge></span><h3>{r.guest}</h3><small><Phone size={12}/>{r.phone??"No contact recorded"}</small></div><dl><dt>Room</dt><dd>{r.room}</dd><dt>Check-in</dt><dd>{date(r.checkIn)}</dd><dt>Scheduled checkout</dt><dd>{stayTimeLabel(r.checkOut)}</dd>{r.status==="CHECKED_OUT"&&<><dt>Actual checkout</dt><dd>{r.actualCheckOut?stayTimeLabel(r.actualCheckOut):"Time unavailable"}</dd></>}<dt>Nights</dt><dd>{r.lodgingNights}</dd></dl></div>
 {r.status==="CHECKED_IN"&&<div className="rc-room-service-pin">
   <div><strong>Guest room-service PIN</strong><small>{r.guest} · Room {r.room}</small></div>
   {shownPin?.reservationId===r.id?<><code aria-label="Four-digit guest PIN">{shownPin.pin}</code>
     <button type="button" onClick={()=>setShownPin(null)}>Hide PIN</button></>
    :<button type="button" disabled={busy} onClick={()=>send({action:"SHOW_ROOM_PIN",reservationId:r.id})}>Show PIN</button>}
 </div>}
 <div className="rc-bill-total"><span>Lodging payment</span><Badge tone={r.lodgingPaid?"green":r.lodgingRefundedMinor>0?"blue":"gold"}>{r.lodgingRefundedMinor>0?"Refunded":r.lodgingPaid?"Paid in full":r.status==="CANCELLED"?"Cancelled":r.lodgingRecorded?"Balance due":"Unpaid"}</Badge><b>{r.lodgingRefundedMinor>0?money(r.lodgingRefundedMinor):r.lodgingPaid?money(r.lodgingPaidMinor):r.status==="CANCELLED"?"—":`${money(lodgingDue)} due`}</b></div>{r.lateCheckoutMinor>0&&<div className="rc-bill-total outstanding"><span>Late checkout due · {r.lateCheckoutRate}% of nightly rate</span><b>{money(r.lateCheckoutMinor)}</b></div>}{r.lateCheckoutCharge&&<div className="rc-bill-total"><span>Late checkout charged{r.lateCheckoutCharge.rate? ` · ${r.lateCheckoutCharge.rate}% of nightly rate`:""}</span><b>{money(r.lateCheckoutCharge.chargedMinor)}{r.lateCheckoutCharge.balanceMinor>0&&` · ${money(r.lateCheckoutCharge.balanceMinor)} owing`}</b></div>}<nav className="rc-detail-tabs" aria-label="Guest details">{["Bill Summary","Stay Details","Room Purchases","Guest Requests"].map(t=><button key={t} className={detail===t?"active":""} onClick={()=>setDetail(t)}>{t}</button>)}</nav>{detail==="Bill Summary"?bill:detail==="Room Purchases"?purchases:detail==="Stay Details"?<dl className="r7-facts"><dt>Guest</dt><dd>{r.guest}</dd><dt>Phone</dt><dd>{r.phone||"Not recorded"}</dd>{r.email&&<><dt>Email</dt><dd>{r.email}</dd></>}<dt>Reservation</dt><dd>{r.reference}</dd><dt>Room type</dt><dd>{r.roomType}</dd><dt>Arrival</dt><dd>{date(r.checkIn)}</dd><dt>Scheduled departure</dt><dd>{stayTimeLabel(r.checkOut)}</dd>{r.status==="CHECKED_OUT"&&<><dt>Actual departure</dt><dd>{r.actualCheckOut?stayTimeLabel(r.actualCheckOut):"Time unavailable"}</dd></>}<dt>Status</dt><dd>{status(r.status)}</dd></dl>:<Empty title="No connected guest requests" detail="This panel will show recorded requests when the guest-request workflow is connected."/>}{r.lodgingReceipts.length>0&&<details className="rc-lodging-payment"><summary>Lodging Payment History</summary>
 <div className="table-scroll"><table><thead><tr><th>Date and time</th><th>Receipt</th><th>Method</th><th>Amount</th></tr></thead>
 <tbody>{r.lodgingReceipts.map(payment=><tr key={payment.reference}><td>{new Date(payment.at).toLocaleString("en-GB",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"Africa/Lagos"})}</td><td>{payment.reference}</td>
 <td>{staffPaymentLabels[payment.method as StaffPaymentMethod]??payment.method}</td><td>{money(payment.amountMinor)}</td></tr>)}</tbody></table></div>
 </details>}{lodgingPayment}{due>0&&<button className="rc-balance-button" disabled={busy} onClick={()=>setDialog("debt")}>Record Outstanding Balance<ChevronRight size={14}/></button>}</>:<Empty title="No guest selected" detail={tab==="Rooms"?"Use Reserve Room for a future stay or Check In for a walk-in.":"Select a reservation to view the guest’s stay and recorded bill."}/>}</Panel>
   <Panel title={room?roomDisplayLabel(room.number,room.displayName):"Room details"} action={room?<Badge tone={tone(room.status)}>{room.status.replaceAll("_"," ")}</Badge>:undefined}>{room&&<p className="rc-room-type">{room.type} · configured rate {money(room.rateMinor)} / night</p>}{roomActions}</Panel>
  </div>
  <section className="rc-mobile-activity"><Panel title="Today's Activity"><div><LogIn/><span>Arrivals expected</span><b>{arrivals}</b></div><div><LogOut/><span>Departures due</span><b>{departures}</b></div><div><CreditCard/><span>Payments pending</span><b>{data.reservations.filter(x=>(isUpcoming(x.status)||x.status==="CHECKED_IN")&&(!x.lodgingPaid||x.chargesMinor>x.paidMinor)).length}</b></div></Panel></section>
  {dialog&&!pending&&<div className="rc-modal-backdrop" onClick={e=>{if(e.target===e.currentTarget&&!busy)setDialog(null)}}><section className="rc-modal" role="dialog" aria-modal="true" aria-label={dialogTitle}><header><h2>{dialogTitle}</h2><button disabled={busy} onClick={()=>setDialog(null)} aria-label="Close dialog"><X/></button></header>{picking?<div className="rc-action-picker">
   <label>{dialog==="check-in-picker"?"Find a reservation":"Find a checked-in guest"}
    <input autoFocus value={pickerSearch} onChange={event=>setPickerSearch(event.target.value)}
      placeholder="Guest name, room or reservation"/>
   </label>
   {pickerStays.map(booking=><button className="rc-picker-row" type="button" key={booking.id}
    onClick={()=>dialog==="check-in-picker"?checkInStay(booking):checkOutStay(booking)}>
    <span><b>{booking.guest}</b><small>{roomDisplayLabel(booking.room,roomsById.get(booking.roomId)?.displayName)} · {booking.reference}</small></span>
    <small>{dialog==="check-in-picker"?(booking.lodgingPaid?"Paid":booking.lodgingPaidMinor>0?"Part paid":"Payment required"):(booking.checkoutBalanceMinor>0?"Balance owing":booking.lateCheckoutMinor>0?"Late fee due":"In house")}</small><ChevronRight/>
   </button>)}
   {!pickerStays.length&&<p>{dialog==="check-in-picker"
    ? pickerSearch.trim()?"No matching reservations.":"No reservations are ready for check-in today."
    : "No checked-in guests match."}</p>}
   {dialog==="check-in-picker"&&<button type="button" onClick={()=>openWalkIn()}>Back to new guest</button>}
  </div>:dialog==="bill"?bill:<form onSubmit={e=>{e.preventDefault();const fields=Object.fromEntries(new FormData(e.currentTarget));if(dialog==="walk-in"){
 if(!walkInRoom)return;
 const {name,phone,checkIn,checkOut,nights,...payment}=fields;
 send({action:"CREATE",name,phone,checkIn,checkOut,nights,roomId:walkInRoom.id,checkInNow:true,payment});
 }else if(dialog==="pay-check-in"){send({action:"PAY_LODGING",reservationId:r?.id,...fields,checkInNow:true});}
 else if(dialog==="extend"){send({action:"EXTEND_STAY",reservationId:r?.id,expectedCheckoutAt:r?.checkOut,...fields});}
 else if(dialog==="checkout-credit"){send({action:"CHECK_OUT_ON_CREDIT",reservationId:r?.id,expectedBalanceMinor:due+(r?.lateCheckoutMinor??0),...fields});}
 else if(dialog==="room-payment"){send({action:"PAY_ROOM_CHARGE",reservationId:r?.id,orderId:chargeId,...fields});}
 else if(dialog==="late-checkout"){send({action:"PAY_LATE_CHECKOUT",reservationId:r?.id,...fields});}
 else if(dialog==="create"){
  if(!chosenBookingRooms.length||bookingUnavailable)return;
  const {name,phone,checkIn,checkOut,nights}=fields;
  send({action:"CREATE",name,phone,checkIn,checkOut,nights,roomIds:chosenBookingRooms.map(entry=>entry.id),
   deposits:readReservationDeposits(new FormData(e.currentTarget),chosenBookingRooms,count)});
 }else if(dialog==="cancel"){
  send({action:"CANCEL",reservationId:r?.id,reason:fields.reason,expectedRefundMinor:refundMinor,refundConfirmed:fields.refundConfirmed==="on",refundReference:fields.refundReference});
 }else {send({action:dialog==="assign"?"ASSIGN_ROOM":"OUTSTANDING",reservationId:r?.id,...fields});}}}>{bookingForm?<div className="rc-form-grid">
 {dialog==="walk-in"&&<div className="rc-form-wide"><button type="button" onClick={()=>openPicker("check-in-picker")}>Check in a reservation</button></div>}
 <label>Full Name<PersonNameInput autoFocus required name="name" minLength={2} maxLength={120}/></label><label>Contact Number<input required name="phone" type="tel" minLength={7} maxLength={30}/></label><label>Check-in Date<input required type="date" name="checkIn" min={today} value={checkInDate} onChange={event=>setArrivalDate(event.target.value)} readOnly={dialog==="walk-in"}/></label>
 <label>Number of nights<input required type="number" min="1" max="365" step="1" name="nights" value={nights} onChange={event=>setNights(event.target.value)}/></label>
 <input type="hidden" name="checkOut" value={departureDate}/>
 {dialog==="walk-in"?<>
  <label className="rc-form-wide">Available room<select required value={walkInRoom?.id??""} onChange={event=>setWalkInRoomId(event.target.value)}>
   <option value="">Choose a room</option>
   {walkInRooms.map(entry=><option key={entry.id} value={entry.id}>{roomDisplayLabel(entry.number,entry.displayName)} · {entry.type} · {money(entry.rateMinor)} / night</option>)}
  </select></label>
  {!walkInRooms.length&&<p className="rc-form-wide">No rooms are available for the selected number of nights.</p>}
  {walkInRoom&&<PaymentFields nights={validNights?count:0} rate={walkInRoom.rateMinor} allowPartial/>}
 </>:<>
  <fieldset className="rc-form-wide rc-multi-room">
   <legend>Rooms for this reservation</legend>
   {roomOptions.map(entry=>{
    const unavailable=entry.status==="OCCUPIED"||isRoomBooked(entry.id);
    return <label key={entry.id}><input type="checkbox" checked={selectedBookingRooms.includes(entry.id)}
     disabled={unavailable&&!selectedBookingRooms.includes(entry.id)}
     onChange={event=>setSelectedBookingRooms(current=>event.target.checked?[...current,entry.id]:current.filter(id=>id!==entry.id))}/>
     <span>{roomDisplayLabel(entry.number,entry.displayName)} · {entry.type} · {money(entry.rateMinor)} / night{entry.status==="OCCUPIED"?" · Occupied":unavailable?" · Booked":""}</span>
    </label>;
   })}
  </fieldset>
  {bookingUnavailable&&<p role="alert" className="rc-form-wide">Deselect booked rooms or change the reservation dates.</p>}
  <p className="rc-form-wide">{chosenBookingRooms.length} room(s) · Lodging total <strong>{money(reservationTotal)}</strong></p>
  {validNights&&<ReservationDepositFields rooms={chosenBookingRooms.map(entry=>({...entry,label:roomDisplayLabel(entry.number,entry.displayName)}))} nights={count}/>}
 </>}
 {departureDate&&<p className="rc-form-wide">Checkout {date(departureDate+"T12:00:00+01:00")} at 12 noon.</p>}

 </div>:dialog==="pay-check-in"&&r?<div className="rc-form-grid"><PaymentFields nights={r.lodgingNights} rate={r.nightlyRateMinor} billed={r.lodgingBilledMinor||undefined} balance={lodgingDue} allowPartial/></div>
 :dialog==="extend"&&r?<div className="rc-form-grid"><label>Additional nights<input type="number" min="1" max="365" step="1" required name="additionalNights" value={additionalNights} onChange={event=>setAdditionalNights(event.target.value)}/></label><PaymentFields nights={extensionCount} rate={r.nightlyRateMinor}/></div>
 :dialog==="checkout-credit"&&r?<div className="rc-form-grid">
 <p className="rc-form-wide">{r.guest} owes {money(due+r.lateCheckoutMinor)}. Record the remaining payments on the guest’s bill, or register a debt for a regular customer or acquaintance.</p>
 <label>Debtor name<input name="customerName" defaultValue={r.guest} required minLength={2} maxLength={120}/></label>
 <label>Phone number<input type="tel" name="phone" defaultValue={r.phone??""} required minLength={7} maxLength={30}/></label>
 <label>Customer relationship<select name="reason" required><option value="">Select relationship</option><option value="REGULAR">Regular customer</option><option value="ACQUAINTANCE">Acquaintance</option></select></label>
 <label>Promised payment date<input type="date" name="dueDate" required/></label>
 </div>
 :dialog==="room-payment"&&selectedCharge?<div className="rc-form-grid">
 <p className="rc-form-wide">{selectedCharge.reference} · {selectedCharge.items.join(", ")}</p>
 <PaymentFields key={selectedCharge.id} nights={0} rate={0} fee={selectedCharge.balanceMinor} chargeLabel="Balance due" allowPartial/>
 </div>
 :dialog==="late-checkout"&&r?<div className="rc-form-grid"><PaymentFields nights={0} rate={0} fee={r.lateCheckoutMinor} chargeLabel={`Late checkout due · ${r.lateCheckoutRate}% of the nightly rate`}/></div>:dialog==="assign"?<label>Available room<select required name="roomId"><option value="">Select room</option>{data.rooms.filter(x=>x.status==="AVAILABLE").map(x=><option key={x.id} value={x.id}>Room {x.number} · {x.type}</option>)}</select></label>:dialog==="debt"?<><dl className="r7-facts"><dt>Guest Name</dt><dd>{r?.guest}</dd><dt>Contact</dt><dd>{r?.phone??"Not recorded"}</dd><dt>Source</dt><dd>{r?.reference} · Room {r?.room}</dd><dt>Amount</dt><dd>{money(due)}</dd></dl><label>Reason for Outstanding Balance<select required name="reason"><option value="">Select reason</option><option>Awaiting bank transfer</option><option>Approved credit requested</option><option>Payment dispute</option><option>Other</option></select></label><label>Due Date<input required type="date" name="dueDate"/></label><label>Notes (optional)<textarea name="notes" maxLength={500}/></label><p className="rc-approval-notice"><Info/>This request is sent for management review. No automatic debt, payment or write-off is created.</p></>:<>
  <label>Cancellation reason<textarea required name="reason" maxLength={500}/></label>
  {refundMinor>0&&<>
   <p>Refund due <strong>{money(refundMinor)}</strong></p>
   <ul>{r?.refundPayments.map(payment=><li key={payment.id}>{staffPaymentLabels[payment.method as StaffPaymentMethod]??payment.method} · {money(payment.amountMinor)}</li>)}</ul>
   {refundReferenceRequired&&<label>Bank or terminal refund reference<input name="refundReference" maxLength={100} required/></label>}
   <label><input type="checkbox" name="refundConfirmed" required/> I have returned the amount shown to the guest.</label>
  </>}
 </>}<footer><button type="button" disabled={busy} onClick={()=>setDialog(null)}>Cancel</button><button className="r7-gold" disabled={busy||(bookingForm&&!validNights)||(dialog==="create"&&(!chosenBookingRooms.length||bookingUnavailable))||(dialog==="walk-in"&&!walkInRoom)||(dialog==="extend"&&!r?.nightlyRateMinor)||(dialog==="pay-check-in"&&!r?.nightlyRateMinor)}>{busy?"Saving…":dialog==="checkout-credit"?"Register Debt & Check Out":dialog==="room-payment"?"Save Payment":dialog==="debt"?"Submit for Review":dialog==="walk-in"||dialog==="pay-check-in"?"Record Payment & Check In":dialog==="extend"?"Pay & Extend Stay":dialog==="late-checkout"?"Pay & Check Out":bookingForm?"Reserve Rooms":dialog==="assign"?"Save Room Change":refundMinor>0?"Cancel and Record Refund":"Confirm Cancellation"}</button></footer></form>}</section></div>}
  {pending&&<div className="rc-modal-backdrop"><section className="rc-modal" role="dialog" aria-modal="true" aria-label={pending.action==="SHOW_ROOM_PIN"?"Verify to show room-service PIN":"Verify booking action"}>
   <header><h2>Verify booking action</h2><button type="button" disabled={busy} onClick={()=>{setPending(null);setDialog(null)}} aria-label="Close verification"><X/></button></header>
   {busy?<p role="status">Saving…</p>:<StaffServiceVerification purpose="RECEPTION" submitLabel={pending.action==="SHOW_ROOM_PIN"?"Verify and show PIN":"Verify and save"} onVerified={proof=>void save(pending,proof)}/>}
   {actionError&&<p role="alert">{actionError}</p>}
  </section></div>}
 </div>;
}
