export type QuantityEvidence={status:string;ordered:number;prepared:number;rejected:number;waste:number};
export function usablePrepared(e:Pick<QuantityEvidence,"prepared"|"rejected"|"waste">){return e.prepared-e.rejected-e.waste}
export function completedQuantityMismatch(e:QuantityEvidence){return ["READY","COLLECTED"].includes(e.status)&&usablePrepared(e)!==e.ordered}
export function readyWithoutProduction(e:QuantityEvidence){return ["READY","COLLECTED"].includes(e.status)&&e.prepared===0&&e.ordered>0}
export function issuedQuantityMismatch(e:{status:string;ordered:number;issued:number;issueRecorded:boolean}){return e.status==="COLLECTED"&&e.issueRecorded&&e.issued!==e.ordered}
export function servedWithoutProduction(orderStatus:string,e:Omit<QuantityEvidence,"status">){return orderStatus==="COMPLETED"&&usablePrepared(e)<e.ordered}
export function settlementOverdue(input:{orderStatus:string;completedAt:Date|null;now:Date;graceMinutes:number|null;settled:boolean}){return input.graceMinutes!==null&&input.graceMinutes>0&&input.orderStatus==="COMPLETED"&&!!input.completedAt&&input.now.getTime()-input.completedAt.getTime()>=input.graceMinutes*60_000&&!input.settled}
export function canManagerReview(managerId:string,respondentIds:string[],allSubmitted:boolean){if(respondentIds.includes(managerId))throw Error("SELF_REVIEW_FORBIDDEN");if(!allSubmitted)throw Error("RESPONSES_PENDING");return true}
export function configuredSettlementGrace(value:string|undefined){if(!value)return null;const parsed=Number(value);return Number.isInteger(parsed)&&parsed>0&&parsed<=10080?parsed:null}
export function visibleEmployeeResponses<T extends {userId:string;status:string;responses:TResponse[]},TResponse>(respondents:T[],userId:string){const own=respondents.find(r=>r.userId===userId);const submitted=own?.status==="SUBMITTED";return respondents.flatMap(r=>r.responses.map(response=>({response,isOwn:r.userId===userId}))).filter(x=>x.isOwn||submitted)}
