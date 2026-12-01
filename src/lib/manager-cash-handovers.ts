import "server-only";
import {requireCashHandoverManager} from "@/lib/authorization";
import {assignedQueue,type ManagerHandoverQueueItem} from "@/lib/cash-handover-service";

export type ManagerCashData={connected:boolean;asOf:number;handovers:ManagerHandoverQueueItem[];managerId:string};
const empty:ManagerCashData={connected:false,asOf:0,handovers:[],managerId:""};

export async function getManagerCashHandovers():Promise<ManagerCashData>{
 try{const manager=await requireCashHandoverManager();return{connected:true,asOf:Date.now(),handovers:await assignedQueue(manager),managerId:manager.id}}catch{return empty}
}
