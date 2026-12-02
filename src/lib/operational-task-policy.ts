export const taskStatuses=["OPEN","ASSIGNED","ACKNOWLEDGED","IN_PROGRESS","COMPLETED","CANCELLED"] as const;
export type TaskStatus=(typeof taskStatuses)[number];
export type TaskAction="ACKNOWLEDGE"|"START"|"COMPLETE"|"ADD_NOTE";

export const managerTaskPermissions={
 CREATE:"task.assign",
 PRIORITY:"task.priority",
 DUE:"task.due",
 REASSIGN:"task.reassign",
 CANCEL:"task.reassign",
 REVIEW:"task.review",
 REQUEST_EXPLANATION:"task.request_explanation",
 SERVICE_HANDOVER:"service.assign",
} as const;

export function hasExplicitPermission(permissions:string[],permission:string){return permissions.includes("*")||permissions.includes(permission)}

export function assertManagerTaskPermission(account:{role:string;permissions:string[]},action:keyof typeof managerTaskPermissions){
 if(account.role!=="MANAGER"||!hasExplicitPermission(account.permissions,managerTaskPermissions[action]))throw Error("FORBIDDEN");
}

export function nextStaffTaskStatus(status:TaskStatus,action:TaskAction){
 if(action==="ADD_NOTE")return status;
 const allowed:Partial<Record<TaskStatus,Partial<Record<TaskAction,TaskStatus>>>>={
  OPEN:{ACKNOWLEDGE:"ACKNOWLEDGED"},
  ASSIGNED:{ACKNOWLEDGE:"ACKNOWLEDGED"},
  ACKNOWLEDGED:{START:"IN_PROGRESS"},
  IN_PROGRESS:{COMPLETE:"COMPLETED"},
 };
 const next=allowed[status]?.[action];if(!next)throw Error("INVALID_TASK_TRANSITION");return next;
}

export function taskDepartmentEligible(department:string|null,duty:string){
 if(!department)return true;
 const d=department.toUpperCase(),active=duty.toUpperCase();
 if(d==="KITCHEN")return active==="KITCHEN";
 if(d==="INDOOR_BAR")return ["INDOOR_BAR_SERVICE","INDOOR_BAR_POS"].includes(active);
 if(d==="LOUNGE")return ["LOUNGE_SERVICE","LOUNGE_POS"].includes(active);
 if(d==="LAUNDRY")return active==="LAUNDRY";
 if(d==="HALL")return ["HALL","EVENT_SERVICE"].includes(active);
 if(d==="RECEPTION"||d==="GUEST_FOLLOW_UP")return ["RECEPTION","RECEPTION_POS"].includes(active);
 return false;
}

export function taskDepartmentAuthorized(department:string|null,permissions:string[]){
 const has=(permission:string)=>permissions.includes("*")||permissions.includes(permission);
 if(!department)return has("task.execute");
 const required=({KITCHEN:"kitchen.record_production",INDOOR_BAR:"order.create",LOUNGE:"order.create",LAUNDRY:"laundry.manage",HALL:"hall.manage",RECEPTION:"reservation.manage",GUEST_FOLLOW_UP:"reservation.manage"} as Record<string,string>)[department.toUpperCase()];
 return !!required&&has("task.execute")&&has(required);
}

export function assertStaffTaskAccess(task:{propertyId:string;serviceArea:string;assignedDepartment:string|null;assignedToId:string|null;status:string},actor:{id:string;propertyId:string;outletIds:string[];permissions:string[]}){
 if(task.propertyId!==actor.propertyId||!actor.outletIds.includes(task.serviceArea)||["CANCELLED"].includes(task.status)||!taskDepartmentAuthorized(task.assignedDepartment,actor.permissions)||task.assignedToId&&task.assignedToId!==actor.id)throw Error("FORBIDDEN");
}

export function safeTaskProjection<T extends {id:string;type:string;status:string;title:string;serviceArea:string;assignedDepartment:string|null;priority:string;dueAt:Date|null;version:number;createdAt:Date;updatedAt:Date;assignedTo?:{id:string;name:string;staffId:string|null}|null;createdBy?:{id:string;name:string}|null;events?:Array<{id:string;action:string;note:string|null;createdAt:Date;actor:{name:string}}>;}>(task:T){
 return {id:task.id,type:task.type,status:task.status,title:task.title,serviceArea:task.serviceArea,assignedDepartment:task.assignedDepartment,priority:task.priority,dueAt:task.dueAt?.toISOString()??null,version:task.version,createdAt:task.createdAt.toISOString(),updatedAt:task.updatedAt.toISOString(),assignedTo:task.assignedTo?{id:task.assignedTo.id,name:task.assignedTo.name,staffId:task.assignedTo.staffId}:null,createdBy:task.createdBy?{id:task.createdBy.id,name:task.createdBy.name}:null,history:task.events?.map(e=>({id:e.id,action:e.action,note:e.note,at:e.createdAt.toISOString(),actor:e.actor.name}))??[]};
}
