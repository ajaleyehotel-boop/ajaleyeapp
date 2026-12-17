import { correctionInput, correctionOrderInclude, prepareCorrection } from "@/lib/order-corrections";
import { claimStationOrder, stationSubmittedOrder } from "@/lib/staff-station-order";
import { saleProductFilter } from "@/lib/stock-units";
import { destinationForProduct } from "@/lib/production-policy";
import { drinkLineActions, recordDrinkLines } from "@/lib/staff-drink-lines";
import { serviceActor } from "@/lib/staff-service-actor";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getStaffContext } from "@/lib/staff-access";
import { orderBalance } from "@/lib/accounting";
import {createHash, randomUUID} from "node:crypto";
import {detectOperationalDiscrepancies} from "@/lib/discrepancy-detector";
import {canCoverServiceLocations,terminalRules} from "@/lib/staff-service-rules";
import { trackServedIngredients } from "@/lib/ingredient-yields";
import { guestOrderSource } from "@/lib/room-service-routing";
import { emitOperationalEvent, emitOperationalEvents, operationalAudience } from "@/lib/operational-events";
import { cancellationNeedsVerification, cancellationReasonRequired, recordOrderCancellation } from "@/lib/order-cancellation";
const count=z.number().int().min(0).max(9999);
const schema=z.object({correction:correctionInput.optional(),eventId:z.string().uuid(),verificationToken:z.string().optional(),deviceId:z.string().optional(),orderId:z.string().optional(),itemId:z.string().optional(),productId:z.string().optional(),action:z.enum(["ACCEPT","PREPARE","READY","COLLECT","PRODUCTION","KITCHEN_ONLY","SERVE","DRINK_READY","ACCEPT_DRINKS","NOTE","CANCEL","CORRECTION","EDIT_ORDER","HANDOVER","ADD_ITEM",...drinkLineActions]),quantity:z.number().int().min(1).max(99).optional(),text:z.string().trim().max(500).optional(),received:count.optional(),prepared:count.optional(),rejected:count.optional(),extras:count.optional(),remakes:count.optional(),waste:count.optional()});
export async function GET() {
 const context = await getStaffContext();
 if (!context?.user.permissions.includes("pos.login") || !context.allowed.some(section => ["orders", "indoor-bar"].includes(section))) {
  return NextResponse.json({ error: "Sign in at an authorized staff station." }, { status: 403 });
 }
 const products = await prisma.product.findMany({
  where: { propertyId: context.user.propertyId, active: true, ...saleProductFilter, productionClass: { in: ["FOOD", "DRINK"] } },
  select: { id: true, name: true, category: true, priceMinor: true, productionClass: true }, orderBy: { name: "asc" },
 });
 return NextResponse.json({ products: products.map(product => ({ ...product, priceMinor: Number(product.priceMinor) })) }, { headers: { "Cache-Control": "private, no-store" } });
}
export async function POST(request:Request){
 const c=await getStaffContext();if(!c)return NextResponse.json({error:"Sign in at your POS."},{status:403});
 const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Check the action details."},{status:400});const d=parsed.data;
 const kitchenAction=["ACCEPT","PREPARE","READY","COLLECT","PRODUCTION","KITCHEN_ONLY"].includes(d.action);
 if(kitchenAction)return NextResponse.json({error:"Kitchen production is available only in the dedicated Kitchen Station app."},{status:403});
 const stationCancellation = !d.verificationToken && ["CANCEL", "CANCEL_DRINK", "CANCEL_ALL_DRINKS"].includes(d.action);
 const stationAction = stationCancellation || (d.action === "ADD_ITEM" && !d.verificationToken);
 let employee: Awaited<ReturnType<typeof serviceActor>> | null = null;
 try{
  if (!c.user.permissions.includes("pos.login")) throw Error("Sign in at an authorized POS.");
  if (stationCancellation && (!d.orderId || !c.allowed.some(section => ["orders", "indoor-bar"].includes(section)))) {
   throw Error("Open the order at an authorized staff station.");
  }
  if (!stationAction) {
   if(!d.verificationToken||!d.deviceId)throw Error("Verify the original ordering staff first.");
   employee=await serviceActor(c,{verificationToken:d.verificationToken,deviceId:d.deviceId},"ORDER");
  }
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Verify staff."},{status:403})}
 const actorUser = employee?.user ?? { ...c.user, role: "STAFF", outlets: [] };
 const attribution = employee?.attribution ?? { posAccountId: c.user.id, posTerminal: c.user.staffId, shiftId: null };
 const context=c;
 try{const result=await prisma.$transaction(async tx=>{
  const c=context;
  const operationHash=createHash("sha256").update(JSON.stringify({action:d.action,orderId:d.orderId??null,itemId:d.itemId??null,productId:d.productId??null,text:d.text??null,received:d.received??null,prepared:d.prepared??null,rejected:d.rejected??null,extras:d.extras??null,remakes:d.remakes??null,waste:d.waste??null,...(d.quantity === undefined ? {} : { quantity:d.quantity }),...(d.correction ? { correction:d.correction } : {})})).digest("hex");const previous=await tx.auditLog.findUnique({where:{id:d.eventId}});if(previous){if(previous.userId!==actorUser.id||(previous.after as Record<string,unknown>|null)?.operationHash!==operationHash)throw Error("IDEMPOTENCY_KEY_REUSED");return{ok:true,duplicate:true,...(d.action==="CANCEL"?{cancelled:previous.action==="CANCEL_ORDER",itemCancelled:previous.action==="CANCEL_FOOD_ITEM",...(previous.action==="REQUEST_ORDER_EDIT"?{correctionId:previous.id}:{})}:{}),...(previous.action==="REQUEST_ORDER_EDIT"?{reviewRequired:true,correctionId:previous.id}:{})}}
  if("verificationId" in attribution&&attribution.verificationId&&await tx.auditLog.findFirst({where:{propertyId:c.user.propertyId,after:{path:["verificationId"],equals:String(attribution.verificationId)}}}))throw Error("Verification already used. Verify staff again.");
  const drinkAction = drinkLineActions.find(action => action === d.action);
  const order=await tx.order.findFirst({where:{id:d.orderId,outlet:{propertyId:c.user.propertyId}},include:{items:{where:{quantity:{gt:0}},include:{product:{select:{name:true}}}},productionTickets:{select:{department:true,status:true}},outlet:{select:{type:true}}}});if(!order)throw Error("Order unavailable");
  const assignment=actorUser.outlets.find(item=>item.outletId===order.outletId);const terminal=terminalRules[c.user.staffId as keyof typeof terminalRules];
  const serviceType=stationAction||canCoverServiceLocations(actorUser)?order.outlet.type:assignment?.outlet.type;
  const barHandlesGuestDrinks = ["ACCEPT_DRINKS", "SERVE_DRINK", "SERVE_ALL_DRINKS", "CANCEL"].includes(d.action)
   && order.originDevice === guestOrderSource && order.intendedPaymentPoint === "RECEPTION"
   && (terminal?.point === "INDOOR_BAR" || terminal?.point === "LOUNGE") && c.allowed.includes("indoor-bar")
   && order.items.some(item => item.destination === "INDOOR_BAR" || item.destination === "LOUNGE");
  const stationOrder = !stationAction && !barHandlesGuestDrinks && order.staffId !== actorUser.id
   && await stationSubmittedOrder(tx, c.user.propertyId, order.id, order.staffId);
  const mayClaim = stationOrder && !order.currentServiceEmployeeId;
  const assignedEmployee = stationOrder && order.currentServiceEmployeeId === actorUser.id;
  if (!stationAction && !barHandlesGuestDrinks && ((!mayClaim && !assignedEmployee && order.staffId !== actorUser.id) || !serviceType)) {
   throw Error("This order is outside your assignment");
  }
  if(!terminal)throw Error("Sign in at a service station.");
  const sharedBarAction=barHandlesGuestDrinks || ["BAR","LOUNGE"].includes(serviceType??"")&&c.allowed?.includes("indoor-bar")&&["SERVE","DRINK_READY","ACCEPT_DRINKS","ADD_ITEM","CANCEL","EDIT_ORDER",...drinkLineActions].includes(d.action);
  if(order.intendedPaymentPoint!==terminal.point&&!sharedBarAction){
   const createdHere=["SERVE","DRINK_READY","ADD_ITEM","CANCEL","EDIT_ORDER",...drinkLineActions].includes(d.action)&&await tx.auditLog.findFirst({where:{
    propertyId:c.user.propertyId,entityType:"Order",entityId:order.id,action:"CREATE_ORDER",
    after:{path:["posAccountId"],equals:c.user.id},
   },select:{id:true}});
   if(!createdHere)throw Error("Open this order at its original or assigned service station.");
  }
  if(["CANCELLED","VOIDED"].includes(order.status)&&!["NOTE","CORRECTION"].includes(d.action))throw Error("Order is closed");
  if(order.status==="COMPLETED"&&!["NOTE","CORRECTION","SERVE","DRINK_READY","SERVE_DRINK","SERVE_ALL_DRINKS","EDIT_ORDER","CANCEL"].includes(d.action))throw Error("Order is closed");
  if (d.action === "CANCEL") {
   return recordOrderCancellation(tx, {
    orderId: order.id, propertyId: c.user.propertyId, userId: actorUser.id, eventId: d.eventId,
    reason: d.text, operationHash, attribution, verified: Boolean(employee), itemId: d.itemId,
   });
  }
  if (mayClaim) await claimStationOrder(tx, order.id, order.staffId, actorUser.id);
  if (d.action === "EDIT_ORDER") {
   if (!d.correction || !d.text || d.text.length < 5) throw Error("Enter a correction and a reason.");
   const snapshot = await tx.order.findUnique({ where: { id: order.id }, include: correctionOrderInclude });
   if (!snapshot) throw Error("Order unavailable");
   const correction = await prepareCorrection(tx, snapshot, c.user.propertyId, d.correction);
   const duplicate = await tx.auditLog.findFirst({where:{
    propertyId:c.user.propertyId, entityType:"Order", entityId:order.id, userId:actorUser.id,
    action:"REQUEST_ORDER_EDIT", status:"Pending", after:{path:["operationHash"],equals:operationHash},
   },select:{id:true}});
   if (duplicate) return {ok:true,duplicate:true,reviewRequired:true,correctionId:duplicate.id};
   await tx.auditLog.create({ data: {
    id: d.eventId, propertyId: c.user.propertyId, userId: actorUser.id, module: "Staff Orders",
    action: "REQUEST_ORDER_EDIT", status: "Pending",
    entityType: "Order", entityId: order.id, description: `Requested correction for ${order.reference}: ${d.text}`,
    before: correction.before, after: { correction, reason: d.text, operationHash, ...attribution },
   } });
   await emitOperationalEvents(tx, operationalAudience(c.user.propertyId, "Order", order.id, "ORDER_CORRECTION_REQUESTED", 0));
   return { ok: true, reviewRequired: true, correctionId:d.eventId };
  }
  if (d.action === "ADD_ITEM") {
   if (!d.productId || !d.quantity || ["LODGING", "CAR_WASH"].includes(order.serviceType) ||
     ["DRAFT", "COMPLETED", "CANCELLED", "VOIDED"].includes(order.status)) throw Error("Choose a menu item and quantity on an open order.");
   if (order.reservationId && !await tx.reservation.findFirst({ where: { id: order.reservationId, status: "CHECKED_IN", actualCheckOutAt: null }, select: { id: true } })) throw Error("The guest is no longer checked in.");
   if (await tx.auditLog.findFirst({ where: { propertyId: c.user.propertyId, entityId: order.id, action: "MARK_SERVED" }, select: { id: true } })) throw Error("This order has already been served. Create a new order for additional items.");
   const product = await tx.product.findFirst({
    where: { id:d.productId, propertyId:c.user.propertyId, active:true, ...saleProductFilter, productionClass:{ in:["FOOD","DRINK"] } },
    select: { id:true, name:true, priceMinor:true, productionClass:true },
   });
   if (!product) throw Error("Choose an available item from the menu.");
   const destination = destinationForProduct({ productionClass: product.productionClass, serviceLocation: order.serviceLocation ?? "", requestedDestination: "INDOOR_BAR" });
   const matchingTickets = order.productionTickets.filter(ticket => ticket.department === destination ||
    (destination === "INDOOR_BAR" && ticket.department === "LOUNGE"));
   if (matchingTickets.some(ticket => ticket.status === "READY" || ticket.status === "COLLECTED")) {
    throw Error("This service ticket is already ready or served. Create a new order for this item.");
   }
   const total = product.priceMinor * BigInt(d.quantity);
   await tx.order.update({ where:{id:order.id}, data:{
    subtotalMinor:{increment:total}, totalMinor:{increment:total},
    ...(destination === "KITCHEN" ? {status:"SENT_TO_KITCHEN"} : {}),
    items:{create:{productId:product.id, quantity:d.quantity, unitPriceMinor:product.priceMinor, totalMinor:total, destination}},
    ...(!matchingTickets.some(ticket => ticket.department === destination) ? {
     productionTickets:{create:{reference:`PRD-${randomUUID().slice(0,8).toUpperCase()}`,propertyId:c.user.propertyId,department:destination}},
    } : {}),
   } });
   await tx.auditLog.create({data:{
    id:d.eventId, propertyId:c.user.propertyId, userId:actorUser.id, module:"Staff Orders", action:d.action, status:"Success",
    entityType:"Order", entityId:order.id, description:`Added ${d.quantity} × ${product.name} to ${order.reference}`,
    after:{operationHash, productId:product.id, quantity:d.quantity, totalMinor:Number(total), ...attribution},
   }});
   if (destination === "KITCHEN") await emitOperationalEvent(tx, {
    propertyId:c.user.propertyId,audience:"STAFF",entityType:"Order",entityId:order.id,
    eventType:"KITCHEN_ORDER_UPDATED",recordVersion:0,targetDepartment:"KITCHEN",
   });
   return {ok:true};
  }
  if (drinkAction) {
   const result = await recordDrinkLines(tx, order, {
    action: drinkAction, itemId: d.itemId, propertyId: c.user.propertyId, employeeId: actorUser.id,
   });
   await tx.auditLog.create({ data: {
    id: d.eventId, propertyId: c.user.propertyId, userId: actorUser.id, module: "Staff Orders",
    action: d.action, status: "Success", entityType: "Order", entityId: order.id,
    description: `${result.cancelled.length ? "Cancelled" : "Served"} ${result.itemIds.length} drink line(s) on ${order.reference}`,
    after: { operationHash, itemIds: result.itemIds, cancelled: result.cancelled, ...attribution },
   } });
   if (result.cancelled.length) await emitOperationalEvents(tx, operationalAudience(
    c.user.propertyId, "Order", order.id, "ORDER_ITEMS_CANCELLED", 0, { staffBroadcast:true },
   ));
   return { ok: true, orderCompleted: result.orderCompleted };
  }
  let action=d.action as string;const description=d.text??(d.action==="DRINK_READY"?"Confirmed drinks served":d.action);
  let orderCompleted=false;
  const drinksOnlyServed=d.action==="DRINK_READY"&&order.items.length>0&&order.items.every(item=>item.destination!=="KITCHEN");
  if(d.action==="SERVE"){
   if(await tx.auditLog.findFirst({where:{propertyId:c.user.propertyId,entityId:order.id,action:"MARK_SERVED"},select:{id:true}}))return{ok:true,duplicate:true,orderCompleted:order.status==="COMPLETED"};
   const stages=await tx.auditLog.findMany({where:{entityId:order.id,action:{in:["KITCHEN_STAGE","DRINK_READY"]}}});
   if(order.items.some(i=>i.destination==="KITCHEN")&&!stages.some(e=>e.action==="KITCHEN_STAGE"&&e.description==="COLLECTED"))throw Error("Kitchen must record collection before service");
   if(order.items.some(i=>i.destination!=="KITCHEN")&&!stages.some(e=>e.action==="DRINK_READY"))throw Error("Confirm drinks were served first");action="MARK_SERVED";
   if(order.status!=="COMPLETED"){
    const payments=await tx.payment.findMany({where:{orderId:order.id},include:{refunds:true}});const refunds=await tx.refund.findMany({where:{orderId:order.id}});
    if(orderBalance({totalMinor:order.totalMinor,payments,refunds})===0n){
     await tx.order.update({where:{id:order.id},data:{status:"COMPLETED",completedAt:new Date()}});
     orderCompleted=true;
    }
   }
   await trackServedIngredients(tx,c.user.propertyId,order.items);
  }else if(d.action==="ACCEPT_DRINKS"){
   if (!order.items.some(item => item.destination !== "KITCHEN")) throw Error("This order has no drinks to accept.");
   const accepted = await tx.productionTicket.updateMany({
    where: { orderId: order.id, propertyId: c.user.propertyId, department: { in: ["INDOOR_BAR", "LOUNGE"] }, status: "NEW" },
    data: { status: "ACCEPTED", version: { increment: 1 } },
   });
   if (!accepted.count) return { ok: true, duplicate: true };
  }else if(d.action==="DRINK_READY"){
   const reception=serviceType==="HOTEL";
   const destinations=(["INDOOR_BAR","LOUNGE"] as const).filter(destination=>order.items.some(item=>item.destination===destination));
   if(!destinations.length||(!reception&&serviceType!=="BAR"&&serviceType!=="LOUNGE"))throw Error("Drinks service is outside your assigned service area");
   const priorDrinks=await tx.auditLog.findFirst({where:{propertyId:c.user.propertyId,entityId:order.id,action:"DRINK_READY"},select:{id:true}});
   if(priorDrinks&&!drinksOnlyServed)return{ok:true,duplicate:true};
   const served=drinksOnlyServed&&await tx.auditLog.findFirst({
    where:{propertyId:c.user.propertyId,entityId:order.id,action:"MARK_SERVED"},select:{id:true},
   });
   if(served&&order.status==="COMPLETED")return{ok:true,duplicate:true,orderCompleted:true};
   // Serving a drink closes its service ticket. Kitchen production events are only for food.
   await tx.productionTicket.updateMany({
    where:{orderId:order.id,propertyId:c.user.propertyId,department:{in:destinations},status:{not:"COLLECTED"}},
    data:{status:"COLLECTED",version:{increment:1}},
   });
   if(drinksOnlyServed){
    const payments=await tx.payment.findMany({where:{orderId:order.id},include:{refunds:true}});
    const refunds=await tx.refund.findMany({where:{orderId:order.id}});
    if(order.status!=="COMPLETED"&&orderBalance({totalMinor:order.totalMinor,payments,refunds})===0n){
     await tx.order.update({where:{id:order.id},data:{status:"COMPLETED",completedAt:new Date()}});
     orderCompleted=true;
    }
    if(!served)await tx.auditLog.create({data:{
     propertyId:c.user.propertyId,userId:actorUser.id,module:"Staff Orders",action:"MARK_SERVED",status:"Success",
     entityType:"Order",entityId:order.id,description:"Drinks served",after:{terminal:c.user.staffId},
    }});
   }
  }else if(["CORRECTION","HANDOVER"].includes(d.action)){if(!d.text)throw Error("Enter the reason and requested change");action=`REQUEST_${d.action}`;
  }else if(d.action==="NOTE"&&!d.text)throw Error("Enter a note");
  await tx.auditLog.create({data:{id:d.eventId,propertyId:c.user.propertyId,userId:actorUser.id,module:"Staff Orders",action,status:action.startsWith("REQUEST_")?"Pending":"Success",entityType:"Order",entityId:order.id,description,after:{operationHash,action:d.action,text:d.text??null,received:d.received??null,prepared:d.prepared??null,rejected:d.rejected??null,extras:d.extras??null,remakes:d.remakes??null,waste:d.waste??null,itemId:d.itemId??null,...attribution,shiftId:null,terminal:c.user.staffId}}});
  if(action.startsWith("REQUEST_"))await tx.notification.create({data:{propertyId:c.user.propertyId,outletId:order.outletId,type:"APPROVAL",title:`${action.replaceAll("_"," ")}: ${order.reference}`,body:`${actorUser.name}: ${d.text}`,entityType:"OrderException",entityId:order.id}});
  return{ok:true,orderCompleted};
 },{isolationLevel:"Serializable"});if(["PRODUCTION","KITCHEN_ONLY","READY","COLLECT","DRINK_READY","SERVE","CANCEL"].includes(d.action))await detectOperationalDiscrepancies(c.user.propertyId).catch(()=>undefined);return NextResponse.json(result)}catch(error){
  const message=error instanceof Error?error.message:"";
  if(message.includes("production event POS station mismatch")){
   return NextResponse.json({error:"Drinks could not be confirmed at this station. Ask a manager to check the station setup."},{status:409});
  }
  if(message==="PRODUCTION_TICKET_CHANGED"||(error&&typeof error==="object"&&"code" in error&&error.code==="P2034")){
   return NextResponse.json({error:stationAction?"The order changed. Refresh and try again.":"The order changed. Refresh and verify again."},{status:409});
  }
  const expectedMessages=new Set([
   "Verification already used. Verify staff again.", "Order unavailable", "This order is outside your assignment",
   "Sign in at a service station.", "Open this order at its original or assigned service station.", "Order is closed",
   "Kitchen must record collection before service", "Confirm drinks were served first",
   "Drinks service is outside your assigned service area", cancellationReasonRequired,
   cancellationNeedsVerification,
   "Choose a food item on this order.",
   "Enter the reason and requested change", "Enter a note", "Enter a correction and a reason.",
   "The order changed. Refresh and review it before saving.", "This order cannot be edited.", "Choose an item on this order.",
   "Use Cancel order to remove the last item, or choose a positive replacement quantity.", "Choose an available replacement from the same service area.",
   "Enter a change before saving.", "The revised total needs management review.", "Choose an unserved drink.",
   "This cancellation affects an existing payment. Ask a manager to review the payment before cancelling.",
   "Use Edit order to request manager approval for this cancellation.",
   "These drinks have linked service records. Ask a manager to review the cancellation.",
   "Choose a menu item and quantity on an open order.", "Choose an available item from the menu.", "The guest is no longer checked in.",
   "This order has already been served. Create a new order for additional items.",
   "This service ticket is already ready or served. Create a new order for this item.",
   "The order was assigned to another employee. Refresh and try again.",
  ]);
  return NextResponse.json({error:expectedMessages.has(message)?message:"The action could not be saved. Refresh and try again."},{status:400});
 }
}
