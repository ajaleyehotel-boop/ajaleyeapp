import { hotelRoomNumbers, hotelRoomTypes } from "./hotel-room-types";

export const REQUIRED_ROOM_MIX=Object.fromEntries(hotelRoomTypes.map(({name,count})=>[name,count]));
export const TENTATIVE_HOLD_MINUTES=24*60;

export function roomMixReport(rows:{name:string;count:number}[]){
 const actual=Object.fromEntries(rows.map(r=>[r.name.trim().toLowerCase(),r.count]));
 const expected=Object.entries(REQUIRED_ROOM_MIX).map(([name,count])=>({name,expected:count,actual:actual[name.toLowerCase()]??0}));
 const configuredTotal=rows.reduce((sum,row)=>sum+row.count,0);
 return{valid:expected.every(row=>row.actual===row.expected)&&configuredTotal===hotelRoomNumbers.length,expectedTotal:hotelRoomNumbers.length,configuredTotal,types:[...expected,...rows.filter(row=>!expected.some(type=>type.name.toLowerCase()===row.name.trim().toLowerCase())).map(row=>({name:row.name,expected:0,actual:row.count}))],requiresExplicitMapping:expected.some(row=>row.actual!==row.expected)||configuredTotal!==hotelRoomNumbers.length};
}

export function hallClearancePercent(){const value=Number(process.env.HALL_CONFIRMATION_MINIMUM_PERCENT);return Number.isInteger(value)&&value>=1&&value<=100?value:null}
export function hallCleared(bookingMinor:bigint,receivedMinor:bigint,requiredPercent:number|null){if(requiredPercent===null||bookingMinor<=0n)return false;return receivedMinor*100n>=bookingMinor*BigInt(requiredPercent)}
export function activeTentative(expiresAt:Date|null,now=new Date()){return !!expiresAt&&expiresAt>now}
export function overlaps(a:{startsAt:Date;endsAt:Date},b:{startsAt:Date;endsAt:Date}){return a.startsAt<b.endsAt&&a.endsAt>b.startsAt}

export function nextLaundryStage(status:string,service:string){return ({RECEIVED:service==="IRONING"?"IRONING":"WASHING",WASHING:service==="WASH_AND_IRON"?"IRONING":"READY",IRONING:"READY",READY:"DELIVERED"} as Record<string,string>)[status]??null}
