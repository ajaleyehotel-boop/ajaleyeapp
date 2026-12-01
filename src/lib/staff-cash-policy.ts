import { serviceDutyAllowed,terminalRules } from "./staff-service-rules";
export function canCollectOwnOrder(permissions:string[],shift:{duty:string;terminalId:string;outlet:{type:string}}|null,terminalId:string|null){
 const terminal=terminalRules[terminalId as keyof typeof terminalRules];
 return !!terminal&&!!shift&&shift.terminalId===terminalId&&shift.outlet.type===terminal.type&&serviceDutyAllowed("PAYMENT",shift.duty)&&permissions.some(p=>p==="*"||p==="order.create"||p===terminal.permission);
}
export function assertOrderCollector(orderStaffId:string,staffId:string){if(orderStaffId!==staffId)throw Error("Only the staff member who opened this order can record its payment.");}
export function assertCashReceipt(expected:number,declared:number,received:number,note?:string){
 if(!Number.isSafeInteger(received)||received<0)throw Error("Enter the cash physically received.");
 if((received!==expected||received!==declared)&&(!note||note.trim().length<10))throw Error("Explain the difference between expected, declared and received cash.");
}

/**
 * A role is not a handover assignment. Until an authoritative assignment is
 * supplied by the caller, cash-handover amounts and confirmation must remain
 * unavailable.
 */
export function assertAssignedCashHandoverVerifier(
 managerId:string,
 submittingStaffId:string,
 assignedManagerId:string|null|undefined,
){
 if(!assignedManagerId||assignedManagerId!==managerId)throw Error("CASH_HANDOVER_NOT_ASSIGNED");
 if(submittingStaffId===managerId)throw Error("CASH_HANDOVER_SELF_VERIFICATION");
}
