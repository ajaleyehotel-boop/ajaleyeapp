import "server-only";
import type {OperationalEventAudience,Prisma} from "@prisma/client";

export type EventTx=Pick<Prisma.TransactionClient,"operationalEvent">;
export type OperationalSignal={
  propertyId:string;
  audience:OperationalEventAudience;
  entityType:string;
  entityId:string;
  eventType:string;
  recordVersion:number;
  targetEmployeeId?:string|null;
  targetOutletId?:string|null;
  targetDepartment?:string|null;
  requiredPermission?:string|null;
};

/** Must be called with the transaction that commits the authoritative write. */
export async function emitOperationalEvent(tx:EventTx,event:OperationalSignal){
  return tx.operationalEvent.create({data:event,select:{id:true,sequence:true}});
}

export async function emitOperationalEvents(tx:EventTx,events:OperationalSignal[]){
  if(!events.length)return;
  await tx.operationalEvent.createMany({data:events});
}

export function operationalAudience(propertyId:string,entityType:string,entityId:string,eventType:string,recordVersion:number,options:{staffEmployeeId?:string|null;staffOutletId?:string|null;staffBroadcast?:boolean;managerPermission?:string|null;ownerFinancial?:boolean}={}){
  const common={propertyId,entityType,entityId,eventType,recordVersion};
  const events:OperationalSignal[]=[
    {...common,audience:"MANAGER",requiredPermission:options.managerPermission??null},
    {...common,audience:"OWNER_OPERATIONAL"},
  ];
  if(options.staffBroadcast||options.staffEmployeeId||options.staffOutletId)events.push({...common,audience:"STAFF",targetEmployeeId:options.staffEmployeeId??null,targetOutletId:options.staffOutletId??null});
  if(options.ownerFinancial)events.push({...common,audience:"OWNER_FINANCIAL"});
  return events;
}
