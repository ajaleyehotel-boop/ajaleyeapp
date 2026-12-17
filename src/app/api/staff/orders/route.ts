import { defaultPaymentPoint } from "@/lib/staff-rules";
import {destinationForProduct} from "@/lib/production-policy";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getStaffContext } from "@/lib/staff-access";
import { canCoverServiceLocations, staffMayPerformService, terminalRules } from "@/lib/staff-service-rules";
import { saleProductFilter } from "@/lib/stock-units";
import { emitOperationalEvent } from "@/lib/operational-events";
const schema=z.object({idempotencyKey:z.string().uuid(),verificationToken:z.string().optional(),shiftId:z.string().optional(),occurredAt:z.string().datetime(),deviceId:z.string().min(1).max(80),serviceLocation:z.enum(["ROOM","INDOOR_BAR","LOUNGE","WALK_IN"]),tableId:z.string().optional(),reservationId:z.string().optional(),specialRequests:z.string().trim().max(200).optional(),intendedPaymentPoint:z.enum(["RECEPTION","INDOOR_BAR","LOUNGE"]),items:z.array(z.object({productId:z.string().min(1),quantity:z.number().int().min(1).max(99),destination:z.enum(["KITCHEN","INDOOR_BAR","LOUNGE"])})).min(1).max(50)});
export async function POST(request:Request){
 const c=await getStaffContext();if(!c?.allowed.includes("new"))return NextResponse.json({error:"Sign in at an authorized POS centre."},{status:403});
 const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Check order, location and payment point."},{status:400});const data=parsed.data;
 try{
  if (!c.user.permissions.includes("pos.login") || !terminalRules[c.user.staffId as keyof typeof terminalRules] ||
    new Date(data.occurredAt).getTime() > Date.now() + 300000) throw Error("VERIFY");
  const payload = data.verificationToken
   ? (await jwtVerify(data.verificationToken,new TextEncoder().encode(process.env.AUTH_SECRET),{algorithms:["HS256"]})).payload
   : null;
  if (payload && (payload.purpose!=="ORDER"||typeof payload.staffId!=="string"||typeof payload.pinVersion!=="number"||
    !payload.jti||payload.posAccountId!==c.user.id||payload.propertyId!==c.user.propertyId||payload.deviceId!==data.deviceId)) throw Error("VERIFY");
  const employee = payload && typeof payload.staffId === "string"
   ? await prisma.user.findUnique({where:{id:payload.staffId},include:{outlets:true}})
   : null;
  if (payload && (!employee?.active||employee.propertyId!==c.user.propertyId||employee.transactionPinVersion!==payload.pinVersion||
    !staffMayPerformService(employee,"ORDER",c.user.staffId)||(!canCoverServiceLocations(employee)&&!employee.outlets.length))) throw Error("VERIFY");
  const actor=employee??c.user;
  const prior=await prisma.order.findUnique({where:{idempotencyKey:data.idempotencyKey}});
  if (prior) {
   if (prior.originDevice!==data.deviceId) throw Error("VERIFY");
   if (prior.staffId!==actor.id && (payload || !await prisma.auditLog.findFirst({
    where:{propertyId:c.user.propertyId,entityType:"Order",entityId:prior.id,action:"CREATE_ORDER",after:{path:["posAccountId"],equals:c.user.id}},
    select:{id:true},
   }))) throw Error("VERIFY");
   return NextResponse.json({id:prior.id,reference:prior.reference,alreadySaved:true});
  }
   const result=await prisma.$transaction(async tx=>{
   if(payload?.jti && await tx.auditLog.findFirst({where:{userId:actor.id,action:"CREATE_ORDER",after:{path:["verificationId"],equals:payload.jti}}}))throw Error("VERIFY");
   const items=new Map(data.items.map(i=>[i.productId,i]));if(items.size!==data.items.length)throw Error("ITEMS");
   const products=await tx.product.findMany({where:{propertyId:c.user.propertyId,active:true,...saleProductFilter,id:{in:[...items.keys()]}},select:{id:true,priceMinor:true,productionClass:true}});if(products.length!==items.size)throw Error("ITEMS");
    const assignedOutletIds=employee?.outlets.map(assignment=>assignment.outletId) ?? [];
    const flexible=!employee||canCoverServiceLocations(employee);
   const type=data.serviceLocation==="INDOOR_BAR"?"BAR":data.serviceLocation==="LOUNGE"?"LOUNGE":data.serviceLocation==="ROOM"?"HOTEL":c.user.staffId==="IBR-01"?"BAR":c.user.staffId==="LNG-01"?"LOUNGE":"HOTEL";
    let resourceOutletId:string|undefined;
    let table:{id:string;outletId:string}|null=null;
    if(["INDOOR_BAR","LOUNGE"].includes(data.serviceLocation)&&data.tableId){
     table=await tx.diningTable.findFirst({
      where:{id:data.tableId,outletId:flexible?undefined:{in:assignedOutletIds},status:{not:"OUT_OF_SERVICE"},outlet:{propertyId:c.user.propertyId,type:{in:["BAR","LOUNGE"]}}},
      select:{id:true,outletId:true},
     });
     if(!table||(!flexible&&!assignedOutletIds.includes(table.outletId)))throw Error("LOCATION");
     resourceOutletId=table.outletId;
    }else if(data.tableId)throw Error("LOCATION");
    let reservation:{id:string;guestId:string;room:{outletId:string}}|null=null;
    if(data.serviceLocation==="ROOM"){
     if(!data.reservationId)throw Error("LOCATION");
     reservation=await tx.reservation.findFirst({
      where:{id:data.reservationId,status:"CHECKED_IN",room:{outletId:flexible?undefined:{in:assignedOutletIds},outlet:{propertyId:c.user.propertyId,type:"HOTEL"}}},
      select:{id:true,guestId:true,room:{select:{outletId:true}}},
     });
     if(!reservation||(!flexible&&!assignedOutletIds.includes(reservation.room.outletId)))throw Error("LOCATION");
     resourceOutletId=reservation.room.outletId;
    }else if(data.reservationId)throw Error("LOCATION");
    const outlet=await tx.outlet.findFirst({
     where:{id:resourceOutletId??(flexible?undefined:{in:assignedOutletIds}),propertyId:c.user.propertyId,type:table?{in:["BAR","LOUNGE"]}:type,users:flexible?undefined:{some:{userId:actor.id}}},
     select:{id:true},
    });
    if(!outlet||(!flexible&&!assignedOutletIds.includes(outlet.id)))throw Error("OUTLET_ASSIGNMENT");
   const subtotal=products.reduce((s,p)=>s+Number(p.priceMinor)*items.get(p.id)!.quantity,0);
   const lines=products.map(p=>{const line=items.get(p.id)!;const destination=destinationForProduct({productionClass:p.productionClass,serviceLocation:data.serviceLocation,requestedDestination:line.destination});return{productId:p.id,quantity:line.quantity,unitPriceMinor:p.priceMinor,totalMinor:Number(p.priceMinor)*line.quantity,destination}});const departments=[...new Set(lines.map(i=>i.destination))];
    const order=await tx.order.create({data:{reference:`ORD-${new Date().getFullYear()}-${randomUUID().slice(0,6).toUpperCase()}`,idempotencyKey:data.idempotencyKey,outletId:outlet.id,staffId:actor.id,shiftId:null,tableId:table?.id??null,reservationId:reservation?.id,guestId:reservation?.guestId,createdAt:new Date(data.occurredAt),serviceLocation:data.serviceLocation==="LOUNGE"?"INDOOR_BAR":data.serviceLocation,originDevice:data.deviceId,serviceType:data.serviceLocation==="ROOM"?"ROOM_SERVICE":data.serviceLocation==="WALK_IN"?"WALK_IN":"DINE_IN",status:lines.some(i=>i.destination==="KITCHEN")?"SENT_TO_KITCHEN":"OPEN",intendedPaymentPoint:defaultPaymentPoint(data.serviceLocation),specialRequests:data.specialRequests,subtotalMinor:subtotal,totalMinor:subtotal,items:{create:lines},productionTickets:{create:departments.map(department=>({reference:`PRD-${randomUUID().slice(0,8).toUpperCase()}`,propertyId:c.user.propertyId,department}))}},select:{id:true,reference:true}});
   await tx.auditLog.create({data:{propertyId:c.user.propertyId,userId:actor.id,module:"Staff Orders",action:"CREATE_ORDER",status:"Success",entityType:"Order",entityId:order.id,description:`${order.reference} created at ${data.serviceLocation} by ${actor.name}`,after:{posAccountId:c.user.id,posTerminal:c.user.staffId,...(payload?.jti ? {verificationId:payload.jti} : {stationSubmitted:true}),deviceId:data.deviceId,shiftId:null,serviceLocation:data.serviceLocation}}});
    if(departments.includes("KITCHEN"))await emitOperationalEvent(tx,{
     propertyId:c.user.propertyId,audience:"STAFF",entityType:"Order",entityId:order.id,
     eventType:"KITCHEN_ORDER_RECEIVED",recordVersion:0,targetDepartment:"KITCHEN",
    });
    if(table)await tx.diningTable.update({where:{id:table.id},data:{status:"OCCUPIED"}});
   return order;
  },{isolationLevel:"Serializable"});return NextResponse.json(result,{status:201});
 }catch(error){const message=error instanceof Error?error.message:"";return NextResponse.json({error:message==="VERIFY"||message.includes("exp")?"Refresh the signed-in station before submitting.":message.includes("PRODUCTION_CLASS")||message.includes("DRINK_DESTINATION")?"One or more items require an explicit production configuration.":message==="ROUTING"?"This production or payment route is not authorized.":message==="OUTLET_ASSIGNMENT"?"This employee is not assigned to the selected service area. Select their assigned area or ask a manager to update their assignment.":message==="LOCATION"?"Choose a valid service location, occupied room or confirmed event.":"Order could not be saved. Your local copy is retained."},{status:400})}
}
