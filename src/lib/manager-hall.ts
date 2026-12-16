import "server-only";
import { readHallRefund } from "@/lib/hall-refunds";
import {hallBlocksDates,hallDaysBooked,hallIsBooked} from "@/lib/hall-availability";
import {prisma} from "@/lib/prisma";
import {maskContact,safeOperationalSummary} from "@/lib/manager-safe-data";

export type ManagerHallBooking={id:string;reference:string;eventName:string;clientName:string;clientPhone:string|null;clientEmail?:string|null;hall:string;capacity:number|null;startsAt:string;endsAt:string;status:string;blocksDates?:boolean;version:number;clearance:string;paidMinor:number|null;balanceMinor:number|null;bookingMinor:number|null;history:{id:string;time:string;text:string;staff:string;action:string}[];setupTasks:{id:string;text:string;staff:string;complete:boolean}[];conflict:{reference:string;eventName:string;startsAt:string;endsAt:string}|null};
export type ManagerHallHistoryRow = Pick<ManagerHallBooking,
 "id" | "reference" | "eventName" | "clientName" | "clientPhone" | "clientEmail" | "hall" | "startsAt" | "endsAt" | "status"
> & { days: number; dailyRateMinor: number | null; paidMinor: number | null; version: number; refunds: { id: string; amountMinor: number; date: string }[] };

const empty={connected:false,canViewRate:false,history:[] as ManagerHallHistoryRow[],bookings:[] as ManagerHallBooking[],hallName:"Hotel Hall",asOf:0};
export async function getManagerHallData(userId:string){try{
 const user=userId==="local-owner"?await prisma.user.findFirst({where:{role:"OWNER",active:true},select:{propertyId:true,role:true,permissions:true},orderBy:{createdAt:"asc"}}):await prisma.user.findFirst({where:{id:userId,active:true,role:{in:["OWNER","MANAGER"]}},select:{propertyId:true,role:true,permissions:true}});if(!user)return empty;
 const canViewRate = user.role === "OWNER" || user.permissions.some(permission => permission === "*" || permission === "hall.booking.manage");
 const asOf=Date.now();const rows=await prisma.hallBooking.findMany({where:{propertyId:user.propertyId,status:{not:"CANCELLED"}},include:{hall:{select:{name:true,capacity:true}},payments:{select:{amountMinor:canViewRate,id:true}}},orderBy:{startsAt:"asc"},take:150});const events=await prisma.auditLog.findMany({where:{propertyId:user.propertyId,OR:[{entityId:{in:rows.map(r=>r.id)}},{module:{contains:"HALL",mode:"insensitive"}}]},include:{user:{select:{name:true}}},orderBy:{createdAt:"asc"},take:1500});
 const bookings=rows.map(row=>{const paid = canViewRate ? row.payments.reduce((total, payment) => total + Number(payment.amountMinor), 0) : null;const history=events.filter(e=>e.entityId===row.id),tasks=history.filter(e=>/setup|chair|decor|audio|task/i.test(e.action)).map(e=>({id:e.id,text:safeOperationalSummary(e),staff:e.user?.name??"Unassigned",complete:/complete|ready|done/i.test(e.action)})),conflict=rows.find(other=>other.id!==row.id&&other.hallId===row.hallId&&hallBlocksDates(other,new Date(asOf))&&hallIsBooked(row.startsAt,row.endsAt,[{startsAt:other.startsAt.toISOString(),endsAt:other.endsAt.toISOString()}]));return{id:row.id,reference:row.reference,eventName:row.eventName,clientName:row.clientName,clientPhone:maskContact(row.clientPhone),clientEmail:canViewRate?row.clientEmail:null,hall:row.hall.name,capacity:row.hall.capacity,startsAt:row.startsAt.toISOString(),endsAt:row.endsAt.toISOString(),status:row.status,blocksDates:hallBlocksDates(row,new Date(asOf)),version:row.version,paidMinor:paid,balanceMinor:paid===null?null:Math.max(0,Number(row.bookingMinor)-paid),bookingMinor:canViewRate?Number(row.bookingMinor):null,clearance:row.payments.length?"Payment recorded":"Awaiting payment",history:history.map(e=>({id:e.id,time:e.createdAt.toISOString(),text:safeOperationalSummary(e),staff:e.user?.name??"System",action:e.action})),setupTasks:tasks,conflict:conflict?{reference:conflict.reference,eventName:conflict.eventName,startsAt:conflict.startsAt.toISOString(),endsAt:conflict.endsAt.toISOString()}:null}});
 const historyRows = await prisma.hallBooking.findMany({
  where: { propertyId: user.propertyId },
  select: { id: true, reference: true, eventName: true, clientName: true, clientPhone: true, clientEmail: canViewRate, hall: { select: { name: true } }, startsAt: true, endsAt: true, status: true, bookingMinor: canViewRate, version: true, events: canViewRate ? { where: { action: "HALL_REFUND" }, select: { id: true, note: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] } : false, payments: canViewRate ? { select: { amountMinor: true } } : false },
  orderBy: [{ startsAt: "desc" }, { id: "desc" }],
 });
 const history: ManagerHallHistoryRow[] = historyRows.map(row => {
  const days = hallDaysBooked(row.startsAt, row.endsAt);
  const { bookingMinor, payments, events, ...details } = row;
  return {
   ...details,
   hall: row.hall.name,
   clientPhone: maskContact(row.clientPhone),
   clientEmail: canViewRate ? row.clientEmail : null,
   startsAt: row.startsAt.toISOString(),
   endsAt: row.endsAt.toISOString(),
   days,
   refunds: canViewRate ? events.map(event => {
    const { amountMinor, date } = readHallRefund(event.note);
    return { id: event.id, amountMinor, date };
   }) : [],
   paidMinor: canViewRate ? payments.reduce((total, payment) => total + Number(payment.amountMinor), 0) : null,
   dailyRateMinor: canViewRate && days > 0 ? Number(bookingMinor) / days : null,
  };
 });
 const halls=await prisma.hall.findMany({where:{propertyId:user.propertyId,active:true},select:{name:true}});return{connected:true,canViewRate,history,bookings,hallName:halls.length===1?halls[0].name:halls.length?"Hall configuration requires review":"Hotel Hall",asOf};
 }catch{return empty}}
