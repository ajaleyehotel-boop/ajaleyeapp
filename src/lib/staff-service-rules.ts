export const serviceRules={ORDER:{section:"new",permission:"order.create"},KITCHEN:{section:"kitchen",permission:"kitchen.record_production"},RECEPTION:{section:"reception",permission:"reservation.manage"},LAUNDRY:{section:"laundry",permission:"laundry.manage"},HALL:{section:"hall",permission:"hall.manage"},PAYMENT:{section:"pos",permission:"payment"},PERSONAL:{section:"profile",permission:"personal"},TASK:{section:"home",permission:"task.execute"}} as const;
export type ServicePurpose=keyof typeof serviceRules;
export type ServiceOutletAssignment={outletId:string;outlet:{type:string}};
export const hasServicePermission=(permissions:string[],purpose:ServicePurpose,terminalId?:string|null)=>{
 if(purpose==="PERSONAL")return true;
 if(purpose==="KITCHEN")return false;
 if(purpose==="PAYMENT"){
  const terminal=terminalRules[terminalId as keyof typeof terminalRules];
  return !!terminal&&permissions.some(permission=>permission==="*"||permission==="order.create"||permission===terminal.permission);
 }
 return permissions.some(permission=>permission==="*"||permission===serviceRules[purpose].permission);
};
export function serviceAssignmentAllowed(purpose:ServicePurpose,assignments:ServiceOutletAssignment[]){
 if(purpose==="PERSONAL")return true;
 if(!assignments.length||purpose==="KITCHEN")return false;
 if(["RECEPTION","LAUNDRY"].includes(purpose))return assignments.some(item=>item.outlet.type==="HOTEL");
 if(purpose==="HALL")return assignments.some(item=>["HOTEL","RESTAURANT"].includes(item.outlet.type));
 return true;
}
export function serviceDutyAllowed(purpose:ServicePurpose,duty:string){if(purpose==="PERSONAL"||purpose==="TASK")return true;return ({ORDER:["ORDER_TAKING","INDOOR_BAR_SERVICE","LOUNGE_SERVICE","RECEPTION","RECEPTION_POS","INDOOR_BAR_POS","LOUNGE_POS","HALL","EVENT_SERVICE"],KITCHEN:["KITCHEN"],RECEPTION:["RECEPTION","RECEPTION_POS"],LAUNDRY:["LAUNDRY"],HALL:["HALL","EVENT_SERVICE"],PAYMENT:["ORDER_TAKING","INDOOR_BAR_SERVICE","LOUNGE_SERVICE","RECEPTION","RECEPTION_POS","INDOOR_BAR_POS","LOUNGE_POS","HALL","EVENT_SERVICE"]} as Record<string,string[]>)[purpose]?.includes(duty)??false}
export const terminalRules={"RCP-01":{permission:"payment.reception",duty:"RECEPTION_POS",point:"RECEPTION",type:"HOTEL"},"IBR-01":{permission:"payment.indoor_bar",duty:"INDOOR_BAR_POS",point:"INDOOR_BAR",type:"BAR"},"LNG-01":{permission:"payment.lounge",duty:"LOUNGE_POS",point:"LOUNGE",type:"LOUNGE"}} as const;
export function laundryNextStage(stage:string,service="WASH_AND_IRON"){return ({RECEIVED:service==="IRONING"?"IRONING":"WASHING",WASHING:service==="WASH_AND_IRON"?"IRONING":"READY",IRONING:"READY",READY:"DELIVERED"} as Record<string,string>)[stage]??null}
export function drawerMovementMinor(row:{fromLocation:string;toLocation:string;amountMinor:bigint|number},terminalId:string){const source=row.fromLocation.trim().toUpperCase(),destination=row.toLocation.trim().toUpperCase(),terminal=terminalId.trim().toUpperCase();if(source===terminal&&destination===terminal)return 0;if(source===terminal)return -Number(row.amountMinor);if(destination===terminal)return Number(row.amountMinor);return null}
