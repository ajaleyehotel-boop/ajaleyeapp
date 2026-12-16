import { businessRangeBounds } from "@/lib/date-range";
import { assertCashReceipt,assertAssignedCashHandoverVerifier,canCollectOwnOrder } from "@/lib/staff-cash-policy";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getStaffContext } from "@/lib/staff-access";
import { serviceActor } from "@/lib/staff-service-actor";
import { isMoneyReceived } from "@/lib/accounting";
import { drawerMovementMinor } from "@/lib/staff-service-rules";
import { remainingData } from "@/lib/staff-remaining";
import { listOrderDebtors } from "@/lib/order-debtors";
const schema=z.object({verificationToken:z.string(),deviceId:z.string().min(1).max(80),action:z.enum(["READ_DAILY_ACTIVITY","READ","READ_DEBTS","READ_ORDER_DEBTS","RESPONSE","ADDENDUM","START_SHIFT","CLOSE_SHIFT","DEBT_NOTE","DEBT_REQUEST","READ_HANDOVERS","CONFIRM_HANDOVER"]),id:z.string().optional(),text:z.string().trim().max(1000).optional(),idempotencyKey:z.string().uuid().optional(),outletId:z.string().optional(),duty:z.string().optional(),cash:z.number().int().nonnegative().max(10000000000).optional(),pending:z.number().int().nonnegative().optional()});
export async function POST(request:Request){
 const c=await getStaffContext();if(!c)return NextResponse.json({error:"Sign in at your POS centre."},{status:403});const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Check the staff action details."},{status:400});const d=parsed.data;if(d.action==="RESPONSE"||d.action==="ADDENDUM")return NextResponse.json({error:"Use the current clarification response workflow."},{status:410});if(d.action==="START_SHIFT"||d.action==="CLOSE_SHIFT")return NextResponse.json({error:"Shifts are no longer used. Verify the responsible staff member for each action."},{status:400});
 let actor;try{actor=await serviceActor(c,d,"PERSONAL")}catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Staff verification required."},{status:403})}
 const has=(p:string)=>actor.user.permissions.includes("*")||actor.user.permissions.includes(p);
 const debtorScope=actor.user.outlets.some(assignment=>assignment.outlet.type==="HOTEL")&&(has("debtor.view")||has("reservation.manage"));
 try{
  if(d.action==="READ_HANDOVERS"){
   if(actor.user.role!=="MANAGER")return NextResponse.json({error:"Manager verification is required."},{status:403});
   // The current schema has no authoritative manager-to-handover assignment.
   // Do not disclose property-wide amounts based on the MANAGER role alone.
   return NextResponse.json({error:"No assigned cash handover is available."},{status:403});
  }
  if(d.action==="READ_DEBTS"){if(!c.allowed.includes("debtors")||!debtorScope)return NextResponse.json({error:"An authorized Reception assignment is required to view customer balances."},{status:403});return NextResponse.json({debtData:await remainingData("debtors",c,true)})}
  if(d.action==="READ_ORDER_DEBTS"){
   if(!c.allowed.includes("debtors"))return NextResponse.json({error:"Debtor access is not available at this POS."},{status:403});
   const mayReadReceptionRequests=c.user.staffId==="RCP-01"&&debtorScope;
   const [orderDebtors,debtData]=await Promise.all([
    mayReadReceptionRequests?listOrderDebtors(c.user.propertyId,actor.user.id,true):listOrderDebtors(c.user.propertyId,actor.user.id),
    mayReadReceptionRequests?remainingData("debtors",c,true):Promise.resolve(null),
   ]);
   return NextResponse.json({orderDebtors,debtData},{headers:{"Cache-Control":"private, no-store"}});
  }
  if (d.action === "READ_DAILY_ACTIVITY") {
   if (!c.allowed.includes("daily-activity")) return NextResponse.json({ error: "Daily activity is unavailable at this station." }, { status: 403 });
   const { start, end } = businessRangeBounds("today");
   const createdAt = { gte: start, lt: end };
   const propertyId = c.user.propertyId;
   const staffId = actor.user.id;
   const cashPayment = { staffId, method: "CASH" as const, outlet: { propertyId }, order: { serviceType: { not: "CAR_WASH" } } };
   const [receipts, refunds, activity] = await Promise.all([
    prisma.payment.aggregate({
     where: { ...cashPayment, createdAt, status: { in: ["RECORDED", "VERIFIED", "SETTLED", "REFUNDED"] } },
     _sum: { amountMinor: true },
    }),
    prisma.refund.aggregate({ where: { createdAt, payment: cashPayment }, _sum: { amountMinor: true } }),
    prisma.auditLog.findMany({
     where: { propertyId, userId: staffId, createdAt },
     select: { id: true, action: true, description: true, createdAt: true },
     orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
   ]);
   const cashReceived = Number(receipts._sum.amountMinor ?? 0n);
   const cashRefunded = Number(refunds._sum.amountMinor ?? 0n);
   return NextResponse.json({
    daily: {
     staff: actor.user.name, day: start.toISOString(), cashReceived, cashRefunded,
     cashToHandover: cashReceived - cashRefunded,
     activity: activity.map(({ createdAt, ...event }) => ({ ...event, at: createdAt.toISOString() })),
    },
   }, { headers: { "Cache-Control": "private, no-store" } });
  }
  if(d.action==="READ"){
   const[orders,payments,movements,events,cases]=await Promise.all([prisma.order.findMany({where:{staffId:actor.user.id,...(actor.shift?{shiftId:actor.shift.id}:{})},select:{id:true,status:true,totalMinor:true,payments:{include:{refunds:true}}},take:200}),prisma.payment.findMany({where:{staffId:actor.user.id,...(actor.shift?{shiftId:actor.shift.id}:{})},include:{refunds:true},take:200}),actor.shift?prisma.cashMovement.findMany({where:{staffId:actor.user.id,outletId:actor.shift.outletId,createdAt:{gte:actor.shift.startedAt},status:"COMPLETED"}}):Promise.resolve([]),prisma.auditLog.findMany({where:{userId:actor.user.id,propertyId:c.user.propertyId},orderBy:{createdAt:"desc"},take:100}),prisma.varianceCase.findMany({where:{propertyId:c.user.propertyId,OR:[{salesStaffId:actor.user.id},{kitchenStaffId:actor.user.id}]},include:{order:{select:{reference:true}},product:{select:{name:true}},outlet:{select:{name:true}}},orderBy:{createdAt:"desc"},take:100})]);
   const cashier=!!actor.shift&&canCollectOwnOrder(actor.user.permissions,c.user.staffId);const kitchen=actor.shift?.duty==="KITCHEN";
   const total=(method:string)=>payments.filter(p=>p.method===method&&isMoneyReceived(p.method,p.status)).reduce((s,p)=>s+Number(p.amountMinor)-p.refunds.reduce((v,r)=>v+Number(r.amountMinor),0),0);
   const drawer=movements.reduce((s,m)=>s+(drawerMovementMinor(m,actor.shift?.terminalId??"")??0),0);const unclassified=movements.filter(m=>drawerMovementMinor(m,actor.shift?.terminalId??"")===null).length;
   const submittedCash=await prisma.shift.findMany({where:{userId:actor.user.id,outlet:{propertyId:c.user.propertyId},closeStatus:{in:["CASH_AWAITING_RECEIPT","CASH_RECEIVED","CASH_VARIANCE_REVIEW"]}},orderBy:{submittedAt:"desc"},take:20});
   const followups=await prisma.cashHandoverAction.findMany({where:{propertyId:c.user.propertyId,handover:{cashierId:actor.user.id,posAccountId:c.user.id}},select:{id:true,type:true,status:true,createdAt:true,handover:{select:{reference:true,shiftId:true,terminalId:true,status:true}},actor:{select:{name:true}},responses:{where:{respondingEmployeeId:actor.user.id},orderBy:{submittedAt:"asc"},select:{id:true,type:true,explanation:true,recountCashMinor:true,submittedAt:true,late:true}}},orderBy:{createdAt:"desc"},take:50});
   const replies=events.filter(e=>e.action==="CLARIFICATION_RESPONSE");
   return NextResponse.json({profile:{id:actor.user.id,name:actor.user.name,staffId:actor.user.staffId,role:actor.user.role,email:actor.user.email,permissions:actor.user.permissions,outlets:actor.user.outlets.map(x=>({id:x.outletId,name:x.outlet.name,type:x.outlet.type})),lastLogin:actor.user.lastLoginAt?.toISOString()??null},shift:actor.shift?{id:actor.shift.id,duty:actor.shift.duty,terminal:actor.shift.terminalId,startedAt:actor.shift.startedAt.toISOString(),outlet:actor.shift.outlet.name,closeStatus:actor.shift.closeStatus}:null,cash:cashier?{opening:Number(actor.shift!.openingCashMinor),netCash:total("CASH"),drawer,unclassified,expected:Number(actor.shift!.openingCashMinor)+total("CASH")+drawer,card:total("POS_CARD"),transfer:total("BANK_TRANSFER"),roomCharges:payments.filter(p=>p.method==="ROOM_CHARGE"&&!["FAILED","VOIDED","REFUNDED"].includes(p.status)).reduce((s,p)=>s+Number(p.amountMinor),0)}:null,orders:{total:orders.length,unpaid:orders.filter(o=>o.payments.filter(p=>isMoneyReceived(p.method,p.status)).reduce((s,p)=>s+Number(p.amountMinor)-p.refunds.reduce((v,r)=>v+Number(r.amountMinor),0),0)<Number(o.totalMinor)&&!["VOIDED","CANCELLED"].includes(o.status)).length},production:kitchen?events.filter(e=>e.action==="RECORD_PRODUCTION"&&e.createdAt>=(actor.shift?.startedAt??new Date())).map(e=>e.after):[],cases:cases.map(v=>{const own=v.salesStaffId===actor.user.id?v.salesResponse:replies.find(e=>e.entityId===v.id)?.description;return{id:v.id,reference:v.reference,order:v.order?.reference??v.sourceType,product:v.product?.name??"Order",outlet:v.outlet?.name??"Production",sales:Number(v.salesQuantity),kitchen:Number(v.kitchenQuantity),status:v.status,response:own??null,decision:v.managerDecision,at:v.createdAt.toISOString()}}),followups:followups.map(f=>({id:f.id,reference:f.handover.reference,shift:f.handover.shiftId.slice(-6).toUpperCase(),posPoint:f.handover.terminalId,requestingManager:f.actor.name,type:f.type,status:f.status,requestedAt:f.createdAt.toISOString(),handoverStatus:f.handover.status,responses:f.responses.map(r=>({id:r.id,type:r.type,explanation:r.explanation,recountCashMinor:r.recountCashMinor===null?null:Number(r.recountCashMinor),submittedAt:r.submittedAt.toISOString(),late:r.late}))})),handovers:submittedCash.map(s=>({id:s.id,text:`Cash declared ${Number(s.closingCashMinor??0)/100} NGN at ${s.terminalId}`,status:s.closeStatus.replaceAll("_"," "),at:s.submittedAt?.toISOString()??s.startedAt.toISOString()})),activity:events.filter(e=>!kitchen||["RECORD_PRODUCTION","KITCHEN_STAGE","CLARIFICATION_RESPONSE","CLARIFICATION_ADDENDUM","START_SHIFT","CLOSE_SHIFT"].includes(e.action)).map(e=>({id:e.id,entityId:e.entityId,action:e.action,text:e.description,at:e.createdAt.toISOString()}))});
  }
  const result=await prisma.$transaction(async tx=>{
   if(await tx.auditLog.findFirst({where:{userId:actor.user.id,after:{path:["verificationId"],equals:actor.verificationId}}}))throw Error("Verification already used. Verify again.");
   let entityId=d.id??actor.user.id;let description=d.text??d.action;let cashDetails:Record<string,string|number|null>={};
   if(d.action==="CONFIRM_HANDOVER"){
    if(actor.user.role!=="MANAGER")throw Error("Only a verified manager can confirm receipt.");
    const shift=await tx.shift.findFirst({where:{id:d.id,outlet:{propertyId:c.user.propertyId},closeStatus:"CASH_AWAITING_RECEIPT",endedAt:{not:null}}});
    if(!shift)throw Error("Select a pending cash handover from another staff member.");
    // No assignment model exists yet. Deny rather than treating role or
    // property membership as an assignment.
    assertAssignedCashHandoverVerifier(actor.user.id,shift.userId,null);
    const submission=await tx.auditLog.findFirst({where:{propertyId:c.user.propertyId,entityId:shift.id,action:"CLOSE_SHIFT"},orderBy:{createdAt:"desc"}});
    const expected=Number((submission?.after as Record<string,unknown>|null)?.expectedCashMinor);
    if(!Number.isSafeInteger(expected)||d.cash===undefined)throw Error("Cash submission is incomplete.");
    const declared=Number(shift.closingCashMinor??0);assertCashReceipt(expected,declared,d.cash,d.text);
    const status=d.cash===expected&&d.cash===declared?"CASH_RECEIVED":"CASH_VARIANCE_REVIEW";
    const saved=await tx.shift.updateMany({where:{id:shift.id,closeStatus:"CASH_AWAITING_RECEIPT"},data:{closeStatus:status}});
    if(saved.count!==1)throw Error("Cash receipt has already been confirmed.");
    entityId=shift.id;cashDetails={expectedCashMinor:expected,declaredCashMinor:declared,receivedCashMinor:d.cash,differenceMinor:d.cash-expected,staffId:shift.userId,managerId:actor.user.id,note:d.text??null};
    description=`Manager received cash ${d.cash/100} NGN; expected ${expected/100} NGN; staff declared ${declared/100} NGN. ${d.text??""}`;
   }else if(d.action==="RESPONSE"||d.action==="ADDENDUM"){
    if(!has("variance.explain")||!d.text||d.text.length<10)throw Error("Provide at least 10 characters and the assigned clarification permission.");
    const item=await tx.varianceCase.findFirst({where:{id:d.id,propertyId:c.user.propertyId,OR:[{salesStaffId:actor.user.id},{kitchenStaffId:actor.user.id}]}});if(!item)throw Error("This case is not assigned to you.");
    const previous=await tx.auditLog.findFirst({where:{userId:actor.user.id,entityId:item.id,action:"CLARIFICATION_RESPONSE"}});const submitted=item.salesStaffId===actor.user.id?!!item.salesResponse:!!previous;
    if(d.action==="RESPONSE"&&!["PENDING_REVIEW","RESPONSE_SUBMITTED"].includes(item.status))throw Error("This case is closed. You cannot reopen it by submitting a new response.");
    if(d.action==="RESPONSE"&&submitted)throw Error("Your response is permanent. Add an addendum instead.");if(d.action==="ADDENDUM"&&!submitted)throw Error("Submit your initial response first.");
    if(d.action==="RESPONSE"&&item.salesStaffId===actor.user.id)await tx.varianceCase.update({where:{id:item.id},data:{salesResponse:d.text,respondedAt:new Date(),status:"RESPONSE_SUBMITTED"}});entityId=item.id;description=d.text;
   }else{if(!debtorScope)throw Error("Debtor access is not assigned for your current duty.");if(!d.text||d.text.length<5)throw Error("Enter the note or requested change.");const source=await tx.auditLog.findFirst({where:{id:d.id,propertyId:c.user.propertyId,action:"REQUEST_OUTSTANDING_BALANCE"}});if(!source)throw Error("Select a valid balance request.");}
   const action=d.action==="CONFIRM_HANDOVER"?"CONFIRM_CASH_HANDOVER":d.action==="RESPONSE"?"CLARIFICATION_RESPONSE":d.action==="ADDENDUM"?"CLARIFICATION_ADDENDUM":d.action;
   await tx.auditLog.create({data:{propertyId:c.user.propertyId,userId:actor.user.id,module:"Staff Services",action,status:d.action.includes("REQUEST")||d.action==="CLOSE_SHIFT"?"Pending Review":"Success",entityType:d.action.includes("SHIFT")||d.action==="CONFIRM_HANDOVER"?"Shift":d.action.includes("RESPONSE")||d.action==="ADDENDUM"?"VarianceCase":"StaffRecord",entityId,description,after:{...actor.attribution,...cashDetails}}});
   if(["CLOSE_SHIFT","CONFIRM_HANDOVER","DEBT_REQUEST","RESPONSE","ADDENDUM"].includes(d.action))await tx.notification.create({data:{propertyId:c.user.propertyId,type:"APPROVAL",title:`Staff ${d.action.replaceAll("_"," ").toLowerCase()} requires review`,body:description,entityType:"StaffRecord",entityId}});
   return{ok:true};
  },{isolationLevel:"Serializable"});return NextResponse.json(result);
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Action could not be completed."},{status:400})}
}
