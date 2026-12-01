export const REQUIRED_ROOM_MIX={Standard:8,Executive:10,Suite:1} as const;
export const TENTATIVE_HOLD_MINUTES=24*60;

export function roomMixReport(rows:{name:string;count:number}[]){
 const actual=Object.fromEntries(rows.map(r=>[r.name.trim().toLowerCase(),r.count]));
 const expected=Object.entries(REQUIRED_ROOM_MIX).map(([name,count])=>({name,expected:count,actual:actual[name.toLowerCase()]??0}));
 const configuredTotal=rows.reduce((sum,row)=>sum+row.count,0);
 return{valid:expected.every(row=>row.actual===row.expected)&&configuredTotal===19,expectedTotal:19,configuredTotal,types:expected,requiresExplicitMapping:expected.some(row=>row.actual!==row.expected)||configuredTotal!==19};
}

export function hallClearancePercent(){const value=Number(process.env.HALL_CONFIRMATION_MINIMUM_PERCENT);return Number.isInteger(value)&&value>=1&&value<=100?value:null}
export function hallCleared(bookingMinor:bigint,receivedMinor:bigint,requiredPercent:number|null){if(requiredPercent===null||bookingMinor<=0n)return false;return receivedMinor*100n>=bookingMinor*BigInt(requiredPercent)}
export function activeTentative(expiresAt:Date|null,now=new Date()){return !!expiresAt&&expiresAt>now}
export function overlaps(a:{startsAt:Date;endsAt:Date},b:{startsAt:Date;endsAt:Date}){return a.startsAt<b.endsAt&&a.endsAt>b.startsAt}

export function nextLaundryStage(status:string,service:string){return ({RECEIVED:service==="IRONING"?"IRONING":"WASHING",WASHING:service==="WASH_AND_IRON"?"IRONING":"READY",IRONING:"READY",READY:"DELIVERED"} as Record<string,string>)[status]??null}
