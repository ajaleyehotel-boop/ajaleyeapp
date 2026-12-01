import "server-only";
import {prisma} from "@/lib/prisma";
import type {AuthorizedAccount} from "@/lib/authorization";

export async function ownerHandoverAssignments(account:AuthorizedAccount){
 const [handovers,managers]=await Promise.all([
  prisma.cashHandover.findMany({
   where:{propertyId:account.propertyId},
   select:{id:true,reference:true,submittedAt:true,status:true,version:true,terminalId:true,expectedCashMinor:true,submittedCashMinor:true,cashier:{select:{id:true,name:true,staffId:true}},assignments:{orderBy:{assignedAt:"desc"},take:1,select:{id:true,status:true,version:true,manager:{select:{id:true,name:true}}}}},
   orderBy:{submittedAt:"desc"},take:100,
  }),
  prisma.user.findMany({where:{propertyId:account.propertyId,role:"MANAGER",active:true},select:{id:true,name:true,staffId:true},orderBy:{name:"asc"}}),
 ]);
 return{handovers:handovers.map(h=>({id:h.id,reference:h.reference,cashier:h.cashier.name,staffId:h.cashier.staffId??"—",cashierId:h.cashier.id,posPoint:h.terminalId,submittedAt:h.submittedAt.toISOString(),status:h.status,version:h.version,expectedCashMinor:Number(h.expectedCashMinor),submittedCashMinor:Number(h.submittedCashMinor),assignment:h.assignments[0]??null})),managers};
}

export async function changeHandoverAssignment(account:AuthorizedAccount,input:{action:"ASSIGN"|"REASSIGN"|"REVOKE";handoverId:string;managerId?:string;reason?:string;assignmentVersion?:number}){
 return prisma.$transaction(async tx=>{
  const handover=await tx.cashHandover.findFirst({where:{id:input.handoverId,propertyId:account.propertyId},include:{assignments:{where:{status:"ACTIVE"}},receipt:true}});
  if(!handover||handover.receipt)throw Error("HANDOVER_UNAVAILABLE");
  const current=handover.assignments[0];
  if(input.action==="REVOKE"){
   if(!current||input.assignmentVersion===undefined)throw Error("ACTIVE_ASSIGNMENT_REQUIRED");
   const revoked=await tx.cashHandoverAssignment.updateMany({where:{id:current.id,status:"ACTIVE",version:input.assignmentVersion},data:{status:"REVOKED",revokedAt:new Date(),revocationReason:input.reason||"Assignment revoked",version:{increment:1}}});
   if(revoked.count!==1)throw Error("ASSIGNMENT_CHANGED");
   await tx.cashHandoverAction.updateMany({where:{assignmentId:current.id,status:"PENDING"},data:{status:"SUPERSEDED",supersededAt:new Date(),version:{increment:1}}});
   await tx.cashHandover.updateMany({where:{id:handover.id,status:{not:"RECEIVED"}},data:{status:"PENDING_ASSIGNMENT",version:{increment:1}}});
   await tx.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Cash Handover",action:"REVOKE_HANDOVER_ASSIGNMENT",status:"Success",entityType:"CashHandover",entityId:handover.id,description:"Cash handover verification assignment revoked.",after:{assignmentId:current.id}}});
   return{ok:true};
  }
  if(!input.managerId)throw Error("MANAGER_REQUIRED");
  const manager=await tx.user.findFirst({where:{id:input.managerId,propertyId:account.propertyId,role:"MANAGER",active:true},select:{id:true}});
  if(!manager||manager.id===handover.cashierId)throw Error("INELIGIBLE_MANAGER");
  if(current){
   if(input.action!=="REASSIGN"||input.assignmentVersion===undefined)throw Error("ACTIVE_ASSIGNMENT_EXISTS");
   const revoked=await tx.cashHandoverAssignment.updateMany({where:{id:current.id,status:"ACTIVE",version:input.assignmentVersion},data:{status:"REVOKED",revokedAt:new Date(),revocationReason:input.reason||"Reassigned by owner",version:{increment:1}}});
   if(revoked.count!==1)throw Error("ASSIGNMENT_CHANGED");
   await tx.cashHandoverAction.updateMany({where:{assignmentId:current.id,status:"PENDING"},data:{status:"SUPERSEDED",supersededAt:new Date(),version:{increment:1}}});
  }
  const assignment=await tx.cashHandoverAssignment.create({data:{propertyId:account.propertyId,handoverId:handover.id,managerId:manager.id,assignedById:account.id},select:{id:true,version:true}});
  await tx.cashHandover.updateMany({where:{id:handover.id,status:{not:"RECEIVED"}},data:{status:"ASSIGNED",version:{increment:1}}});
  await tx.notification.create({data:{propertyId:account.propertyId,userId:manager.id,type:"APPROVAL",title:"Cash handover assigned",body:"A cash handover verification duty was assigned.",entityType:"CashHandover",entityId:handover.id}});
  await tx.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Cash Handover",action:current?"REASSIGN_HANDOVER":"ASSIGN_HANDOVER",status:"Success",entityType:"CashHandover",entityId:handover.id,description:"Cash handover verification duty assigned.",after:{assignmentId:assignment.id,managerId:manager.id}}});
  return{ok:true,assignmentId:assignment.id,version:assignment.version};
 },{isolationLevel:"Serializable"});
}
