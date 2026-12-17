import {beforeEach,describe,expect,it,vi} from "vitest";

const m=vi.hoisted(()=>({
 context:vi.fn(),actor:vi.fn(),order:vi.fn(),orderSnapshot:vi.fn(),audit:vi.fn(),proofUse:vi.fn(),stages:vi.fn(),update:vi.fn(),claim:vi.fn(),payments:vi.fn(),closeTickets:vi.fn(),notification:vi.fn(),detect:vi.fn(),product:vi.fn(),
}));
vi.mock("@/lib/staff-access",()=>({getStaffContext:m.context}));
vi.mock("@/lib/staff-service-actor",()=>({serviceActor:m.actor}));
vi.mock("@/lib/discrepancy-detector",()=>({detectOperationalDiscrepancies:m.detect}));
vi.mock("@/lib/ingredient-yields",()=>({trackServedIngredients:vi.fn()}));
vi.mock("@/lib/operational-events",()=>({emitOperationalEvent:vi.fn(),emitOperationalEvents:vi.fn(),operationalAudience:()=>[]}));
vi.mock("@/lib/prisma",()=>({prisma:{$transaction:async(fn:(tx:unknown)=>unknown)=>fn({
 auditLog:{findFirst:m.proofUse,findUnique:vi.fn().mockResolvedValue(null),findMany:m.stages,create:m.audit,updateMany:vi.fn()},
 productionEvent:{findFirst:vi.fn().mockResolvedValue(null)},
 productionTicket:{updateMany:m.closeTickets},order:{findFirst:m.order,findUnique:m.orderSnapshot,update:m.update,updateMany:m.claim},payment:{findMany:m.payments},refund:{findMany:vi.fn().mockResolvedValue([])},notification:{create:m.notification},product:{findFirst:m.product},
})}}));

import {POST} from "./route";

const request=(extra:Record<string,unknown>={})=>new Request("http://localhost/api/staff/operations",{method:"POST",body:JSON.stringify({eventId:"40536423-4faf-4afe-88d6-726a73effe60",orderId:"order",action:"SERVE",verificationToken:"proof",deviceId:"device",...extra})});
const actor=(overrides:Record<string,unknown>={})=>({
 user:{id:"staff",name:"Original Staff",staffId:"STAFF",propertyId:"hotel",permissions:["order.create"],outlets:[{outletId:"outlet",outlet:{type:"HOTEL"}}]},
 shift:null,attribution:{verificationId:"proof-1",shiftId:null,posAccountId:"pos",posTerminal:"RCP-01",deviceId:"device"},...overrides,
});
const order=(overrides:Record<string,unknown>={})=>({id:"order",staffId:"staff",outletId:"outlet",intendedPaymentPoint:"RECEPTION",status:"OPEN",totalMinor:10000n,items:[],...overrides});

describe("original staff service confirmation",()=>{
 beforeEach(()=>{
  vi.clearAllMocks();
  m.context.mockResolvedValue({user:{id:"pos",propertyId:"hotel",staffId:"RCP-01",permissions:["pos.login"]},shift:null});
  m.actor.mockResolvedValue(actor());m.order.mockResolvedValue(order());m.proofUse.mockResolvedValue(null);m.stages.mockResolvedValue([]);m.payments.mockResolvedValue([]);m.closeTickets.mockResolvedValue({count:1});m.detect.mockResolvedValue(undefined);
 });

 it("requires fresh staff credentials on a shared POS",async()=>{expect((await POST(request({verificationToken:undefined}))).status).toBe(403);expect(m.audit).not.toHaveBeenCalled()});
 it.each(["EDIT_ORDER", "NOTE", "CORRECTION"])("blocks %s on a cancelled order", async action => {
  m.order.mockResolvedValue(order({status:"CANCELLED"}));
  const result = await POST(request({action,text:"Attempt to modify a cancelled order"}));
  expect(result.status).toBe(400);
  expect(await result.json()).toEqual({error:"Order is closed"});
  expect(m.audit).not.toHaveBeenCalled();
  expect(m.update).not.toHaveBeenCalled();
 });
 it.each(["OPEN","COMPLETED"])("queues removal of a line from a %s order for manager review", async(status)=>{
  const updatedAt = new Date("2026-12-17T20:29:32.127Z");
  const snapshot = order({status,updatedAt,reference:"ORD-1",items:[
   {id:"juice",productId:"juice-product",product:{name:"Juice"},quantity:1,totalMinor:2000n,unitPriceMinor:2000n,_count:{}},
   {id:"malt"},
  ],payments:[],refunds:[],productionTickets:[{status:status==="OPEN"?"NEW":"COLLECTED"}]});
  m.order.mockResolvedValue(snapshot);
  m.orderSnapshot.mockResolvedValue(snapshot);
  const response=await POST(request({action:"EDIT_ORDER",text:"Cancelled",correction:{updatedAt:updatedAt.toISOString(),itemId:"juice",quantity:0}}));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ok:true,reviewRequired:true,correctionId:expect.any(String)});
  expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({
   action:"REQUEST_ORDER_EDIT",status:"Pending",entityId:"order",
  })});
  expect(m.update).not.toHaveBeenCalled();
 });
 it("cancels an unstarted unpaid customer order at the signed-in station", async()=>{
  m.context.mockResolvedValue({...await m.context(),allowed:["orders"]});
  m.order.mockResolvedValue(order({reference:"ORD-001",items:[{id:"food",destination:"KITCHEN"}],productionTickets:[{department:"KITCHEN",status:"ACCEPTED"}],outlet:{type:"HOTEL"},_count:{payments:0,refunds:0}}));
  const response=await POST(request({action:"CANCEL",verificationToken:undefined}));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({cancelled:true});
  expect(m.actor).not.toHaveBeenCalled();
  expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({userId:"pos",action:"CANCEL_ORDER",after:expect.objectContaining({notifyKitchen:true,orderReference:"ORD-001"})})});
 });
 it("sends a paid customer order to manager review without changing the order", async()=>{
  m.context.mockResolvedValue({...await m.context(),allowed:["orders"]});
  m.order.mockResolvedValue(order({productionTickets:[],outlet:{type:"HOTEL"},_count:{payments:1,refunds:0}}));
  const response=await POST(request({action:"CANCEL",text:"Customer requested cancellation",verificationToken:undefined}));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({cancelled:false});
  expect(m.update).not.toHaveBeenCalled();
  expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({action:"REQUEST_CANCELLATION",status:"Pending"})});
 });
 it("requires staff verification when Kitchen preparation has started", async()=>{
  m.context.mockResolvedValue({...await m.context(),allowed:["orders"]});
  m.order.mockResolvedValue(order({items:[{id:"food",destination:"KITCHEN"}],productionTickets:[{department:"KITCHEN",status:"PREPARING"}],outlet:{type:"HOTEL"}}));
  const response=await POST(request({action:"CANCEL",text:"Customer changed their mind",verificationToken:undefined}));
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({error:"Kitchen preparation has started. Verify your Staff ID and PIN to request cancellation."});
  expect(m.audit).not.toHaveBeenCalled();
 });
 it("confirms all remaining drink lines with one verification and omits previously served or cancelled lines", async()=>{
  m.order.mockResolvedValue(order({productionTickets:[],items:[
   {id:"served",destination:"INDOOR_BAR"},
   {id:"juice",destination:"INDOOR_BAR"},
   {id:"malt",destination:"INDOOR_BAR"},
  ]}));
  m.stages.mockResolvedValue([{action:"SERVE_DRINK",after:{itemIds:["served"]}}]);
  m.payments.mockResolvedValue([{method:"CASH",status:"RECORDED",amountMinor:10000n,refunds:[]}]);
  const response=await POST(request({action:"SERVE_ALL_DRINKS"}));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({orderCompleted:true});
  expect(m.actor).toHaveBeenCalledTimes(1);
  expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({action:"SERVE_ALL_DRINKS",
   after:expect.objectContaining({itemIds:["juice","malt"]})})});
 });
 it("adds a menu item to the same order at the stored price and routes it to Kitchen", async()=>{
  m.order.mockResolvedValue(order({productionTickets:[], reference:"ORD-1"}));
  m.product.mockResolvedValue({id:"rice",name:"Jollof Rice",priceMinor:150000n,productionClass:"FOOD"});
  const response=await POST(request({action:"ADD_ITEM",productId:"rice",quantity:2,priceMinor:1}));
  expect(response.status).toBe(200);
  expect(m.update).toHaveBeenCalledWith({where:{id:"order"},data:expect.objectContaining({
   totalMinor:{increment:300000n},items:{create:expect.objectContaining({productId:"rice",quantity:2,destination:"KITCHEN"})},
   productionTickets:{create:expect.objectContaining({department:"KITCHEN"})},
  })});
 });
 it("adds an item at the signed-in station without employee verification", async()=>{
  m.order.mockResolvedValue(order({productionTickets:[], reference:"ORD-1", outlet:{type:"HOTEL"}}));
  m.product.mockResolvedValue({id:"extra",name:"Extra beef",priceMinor:50000n,productionClass:"FOOD"});
  expect((await POST(request({action:"ADD_ITEM",productId:"extra",quantity:3,verificationToken:undefined}))).status).toBe(200);
  expect(m.actor).not.toHaveBeenCalled();
  expect(m.update).toHaveBeenCalledWith({where:{id:"order"},data:expect.objectContaining({totalMinor:{increment:150000n}})});
 });
 it("assigns a station-submitted order to the employee who first verifies a service action", async()=>{
  m.order.mockResolvedValue(order({staffId:"pos", items:[{destination:"KITCHEN"}]}));
  m.stages.mockResolvedValue([{action:"KITCHEN_STAGE",description:"COLLECTED"}]);
  m.proofUse.mockImplementation(async ({where})=>where.after?.path?.[0]==="stationSubmitted"?{id:"station-order"}:null);
  m.claim.mockResolvedValue({count:1});
  expect((await POST(request())).status).toBe(200);
  expect(m.claim).toHaveBeenCalledWith({where:{id:"order",staffId:"pos",currentServiceEmployeeId:null},data:{currentServiceEmployeeId:"staff"}});
 });
 it("rejects legacy Kitchen writes at every shared POS",async()=>{const response=await POST(request({action:"ACCEPT"}));expect(response.status).toBe(403);expect(await response.json()).toEqual({error:"Kitchen production is available only in the dedicated Kitchen Station app."});expect(m.actor).not.toHaveBeenCalled();expect(m.audit).not.toHaveBeenCalled()});
 it("rejects serving another staff member's order",async()=>{m.order.mockResolvedValue(order({staffId:"other"}));expect((await POST(request())).status).toBe(400);expect(m.audit).not.toHaveBeenCalled()});
 it("rejects an order outside the verified staff assignment",async()=>{m.actor.mockResolvedValue(actor({user:{...actor().user,outlets:[{outletId:"other",outlet:{type:"HOTEL"}}]}}));const response=await POST(request());expect(response.status).toBe(400);expect(await response.json()).toEqual({error:"This order is outside your assignment"});expect(m.audit).not.toHaveBeenCalled()});
 it("rejects an unrelated service station",async()=>{m.order.mockResolvedValue(order({intendedPaymentPoint:"LOUNGE"}));const response=await POST(request());expect(response.status).toBe(400);expect(await response.json()).toEqual({error:"Open this order at its original or assigned service station."});expect(m.audit).not.toHaveBeenCalled()});
 it("completes a paid Lounge order at the Reception station where it was created",async()=>{
  m.order.mockResolvedValue(order({intendedPaymentPoint:"LOUNGE",items:[{destination:"KITCHEN"}]}));
  m.stages.mockResolvedValue([{action:"KITCHEN_STAGE",description:"COLLECTED"}]);
  m.payments.mockResolvedValue([{method:"CASH",status:"RECORDED",amountMinor:10000n,refunds:[]}]);
  m.proofUse.mockImplementation(async ({where})=>where.action==="CREATE_ORDER"&&where.after.equals==="pos"?{id:"creation"}:null);
  expect(await (await POST(request())).json()).toMatchObject({orderCompleted:true});
  expect(m.update).toHaveBeenCalledWith({where:{id:"order"},data:expect.objectContaining({status:"COMPLETED"})});
 });
 it("consumes a proof only once",async()=>{m.proofUse.mockResolvedValue({id:"prior"});const response=await POST(request());expect(response.status).toBe(400);expect(await response.json()).toEqual({error:"Verification already used. Verify staff again."});expect(m.audit).not.toHaveBeenCalled()});
 it("records shift-free service while leaving an unpaid order open",async()=>{expect((await POST(request())).status).toBe(200);expect(m.actor).toHaveBeenCalledWith(expect.anything(),{verificationToken:"proof",deviceId:"device"},"ORDER");expect(m.update).not.toHaveBeenCalled();expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({userId:"staff",action:"MARK_SERVED",after:expect.objectContaining({verificationId:"proof-1",shiftId:null})})});expect(JSON.stringify(m.audit.mock.calls)).not.toContain("verificationToken")});
 it("completes an already paid order when service is recorded",async()=>{m.payments.mockResolvedValue([{method:"CASH",status:"RECORDED",amountMinor:10000n,refunds:[]}]);expect((await POST(request())).status).toBe(200);expect(m.update).toHaveBeenCalledWith({where:{id:"order"},data:expect.objectContaining({status:"COMPLETED"})})});
 it("requires Kitchen collection before food can be served",async()=>{m.order.mockResolvedValue(order({items:[{destination:"KITCHEN"}]}));m.stages.mockResolvedValue([{action:"KITCHEN_STAGE",description:"READY"}]);expect((await POST(request())).status).toBe(400);expect(m.audit).not.toHaveBeenCalled();m.stages.mockResolvedValue([{action:"KITCHEN_STAGE",description:"COLLECTED"}]);expect((await POST(request())).status).toBe(200)});
 it.each([10000n,4000n])("records drinks served and completes only when paid: %s",async received=>{
  m.order.mockResolvedValue(order({items:[{destination:"INDOOR_BAR"}]}));
  m.payments.mockResolvedValue([{method:"CASH",status:"RECORDED",amountMinor:received,refunds:[]}]);
  const response=await POST(request({action:"DRINK_READY"}));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({orderCompleted:received===10000n});
  expect(m.update).toHaveBeenCalledTimes(received===10000n?1:0);
  expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({action:"MARK_SERVED"})});
 });
 it("recovers an older paid tab after confirmed service without creating duplicate served history",async()=>{
  m.order.mockResolvedValue(order({items:[{destination:"INDOOR_BAR"}]}));
  m.payments.mockResolvedValue([{method:"CASH",status:"RECORDED",amountMinor:10000n,refunds:[]}]);
  m.proofUse.mockImplementation(async ({where})=>["DRINK_READY","MARK_SERVED"].includes(where.action)?{id:"prior"}:null);
  expect(await (await POST(request({action:"DRINK_READY"}))).json()).toMatchObject({orderCompleted:true});
  expect(m.audit).not.toHaveBeenCalledWith({data:expect.objectContaining({action:"MARK_SERVED"})});
 });
 it("lets Bar Services accept guest drinks without changing the kitchen ticket or marking delivery",async()=>{
  m.context.mockResolvedValue({
   user:{id:"bar-pos",propertyId:"hotel",staffId:"IBR-01",permissions:["pos.login"]},
   allowed:["indoor-bar"],shift:null,
  });
  m.order.mockResolvedValue(order({staffId:"room-ordering-staff",originDevice:"guest-room-service",
   items:[{destination:"KITCHEN"},{destination:"INDOOR_BAR"}]}));
  const response=await POST(request({action:"ACCEPT_DRINKS"}));
  expect(response.status).toBe(200);
  expect(m.closeTickets).toHaveBeenCalledWith({
   where:{orderId:"order",propertyId:"hotel",department:{in:["INDOOR_BAR","LOUNGE"]},status:"NEW"},
   data:{status:"ACCEPTED",version:{increment:1}},
  });
  expect(m.update).not.toHaveBeenCalled();
 });
 it("records Lounge drinks without a shift under the POS station and original server",async()=>{
  m.context.mockResolvedValue({user:{id:"lounge-pos",propertyId:"hotel",staffId:"LNG-01",permissions:["pos.login"]},shift:null});
  m.actor.mockResolvedValue(actor({user:{...actor().user,outlets:[{outletId:"outlet",outlet:{type:"LOUNGE"}}]},attribution:{verificationId:"proof-1",shiftId:null,posAccountId:"lounge-pos",posTerminal:"LNG-01",deviceId:"device"}}));
  m.order.mockResolvedValue(order({intendedPaymentPoint:"LOUNGE",items:[{destination:"LOUNGE"}]}));
  const response=await POST(request({action:"DRINK_READY"}));expect(response.status).toBe(200);
  expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({action:"MARK_SERVED",description:"Drinks served"})});
  expect(m.closeTickets).toHaveBeenCalledWith({where:{orderId:"order",propertyId:"hotel",department:{in:["LOUNGE"]},status:{not:"COLLECTED"}},data:{status:"COLLECTED",version:{increment:1}}});
  expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({userId:"staff",action:"DRINK_READY",after:expect.objectContaining({shiftId:null,terminal:"LNG-01"})})});
 });
 it("lets verified Bar staff confirm guest drinks while leaving food service and the original assignment intact", async()=>{
  m.context.mockResolvedValue({
   user:{id:"bar-pos",propertyId:"hotel",staffId:"IBR-01",permissions:["pos.login"]},
   allowed:["indoor-bar"],shift:null,
  });
  m.order.mockResolvedValue(order({
   staffId:"room-ordering-staff",originDevice:"guest-room-service",productionTickets:[],
   items:[{id:"meal",destination:"KITCHEN"},{id:"drink",destination:"INDOOR_BAR"}],
  }));
  expect((await POST(request({action:"SERVE_ALL_DRINKS"}))).status).toBe(200);
  expect(m.actor).toHaveBeenCalledTimes(1);
  expect(m.claim).not.toHaveBeenCalled();
  expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({action:"DRINK_READY",userId:"staff"})});
  expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({
   action:"SERVE_ALL_DRINKS",after:expect.objectContaining({itemIds:["drink"]}),
  })});
 });
});
