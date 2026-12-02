import {beforeEach,describe,expect,it,vi} from "vitest";

const m=vi.hoisted(()=>({
 context:vi.fn(),actor:vi.fn(),order:vi.fn(),audit:vi.fn(),proofUse:vi.fn(),stages:vi.fn(),update:vi.fn(),payments:vi.fn(),production:vi.fn(),notification:vi.fn(),detect:vi.fn(),
}));
vi.mock("@/lib/staff-access",()=>({getStaffContext:m.context}));
vi.mock("@/lib/staff-service-actor",()=>({serviceActor:m.actor}));
vi.mock("@/lib/production-service",()=>({completeDrinkProduction:m.production}));
vi.mock("@/lib/discrepancy-detector",()=>({detectOperationalDiscrepancies:m.detect}));
vi.mock("@/lib/prisma",()=>({prisma:{$transaction:async(fn:(tx:unknown)=>unknown)=>fn({
 auditLog:{findFirst:m.proofUse,findUnique:vi.fn().mockResolvedValue(null),findMany:m.stages,create:m.audit},
 order:{findFirst:m.order,update:m.update},payment:{findMany:m.payments},refund:{findMany:vi.fn().mockResolvedValue([])},notification:{create:m.notification},
})}}));

import {POST} from "./route";

const request=(extra:Record<string,unknown>={})=>new Request("http://localhost/api/staff/operations",{method:"POST",body:JSON.stringify({eventId:"40536423-4faf-4afe-88d6-726a73effe60",orderId:"order",action:"SERVE",verificationToken:"proof",deviceId:"device",...extra})});
const actor=(overrides:Record<string,unknown>={})=>({
 user:{id:"staff",name:"Original Staff",staffId:"STAFF",propertyId:"hotel",permissions:["order.create"],outlets:[{outletId:"outlet",outlet:{type:"HOTEL"}}]},
 shift:null,attribution:{verificationId:"proof-1",shiftId:null,posAccountId:"pos",posTerminal:"RCP-01",deviceId:"device"},...overrides,
});
const order=(overrides:Record<string,unknown>={})=>({id:"order",staffId:"staff",outletId:"outlet",intendedPaymentPoint:"RECEPTION",status:"OPEN",totalMinor:10000,items:[],...overrides});

describe("original staff service confirmation",()=>{
 beforeEach(()=>{
  vi.clearAllMocks();
  m.context.mockResolvedValue({user:{id:"pos",propertyId:"hotel",staffId:"RCP-01",permissions:["pos.login"]},shift:null});
  m.actor.mockResolvedValue(actor());m.order.mockResolvedValue(order());m.proofUse.mockResolvedValue(null);m.stages.mockResolvedValue([]);m.payments.mockResolvedValue([]);m.production.mockResolvedValue({status:"READY"});m.detect.mockResolvedValue(undefined);
 });

 it("requires fresh staff credentials on a shared POS",async()=>{expect((await POST(request({verificationToken:undefined}))).status).toBe(403);expect(m.audit).not.toHaveBeenCalled()});
 it("rejects legacy Kitchen writes at every shared POS",async()=>{const response=await POST(request({action:"ACCEPT"}));expect(response.status).toBe(403);expect(await response.json()).toEqual({error:"Kitchen production is available only in the dedicated Kitchen Station app."});expect(m.actor).not.toHaveBeenCalled();expect(m.audit).not.toHaveBeenCalled()});
 it("rejects serving another staff member's order",async()=>{m.order.mockResolvedValue(order({staffId:"other"}));expect((await POST(request())).status).toBe(400);expect(m.audit).not.toHaveBeenCalled()});
 it("rejects an order outside the verified staff assignment",async()=>{m.actor.mockResolvedValue(actor({user:{...actor().user,outlets:[{outletId:"other",outlet:{type:"HOTEL"}}]}}));const response=await POST(request());expect(response.status).toBe(400);expect(await response.json()).toEqual({error:"This order is outside your assignment"});expect(m.audit).not.toHaveBeenCalled()});
 it("rejects the wrong shared POS terminal",async()=>{m.order.mockResolvedValue(order({intendedPaymentPoint:"LOUNGE"}));const response=await POST(request());expect(response.status).toBe(400);expect(await response.json()).toEqual({error:"Use the POS centre registered for this order."});expect(m.audit).not.toHaveBeenCalled()});
 it("consumes a proof only once",async()=>{m.proofUse.mockResolvedValue({id:"prior"});const response=await POST(request());expect(response.status).toBe(400);expect(await response.json()).toEqual({error:"Verification already used. Verify staff again."});expect(m.audit).not.toHaveBeenCalled()});
 it("records shift-free service while leaving an unpaid order open",async()=>{expect((await POST(request())).status).toBe(200);expect(m.actor).toHaveBeenCalledWith(expect.anything(),{verificationToken:"proof",deviceId:"device"},"ORDER");expect(m.update).not.toHaveBeenCalled();expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({userId:"staff",action:"MARK_SERVED",after:expect.objectContaining({verificationId:"proof-1",shiftId:null})})});expect(JSON.stringify(m.audit.mock.calls)).not.toContain("verificationToken")});
 it("completes an already paid order when service is recorded",async()=>{m.payments.mockResolvedValue([{method:"CASH",status:"RECORDED",amountMinor:10000,refunds:[]}]);expect((await POST(request())).status).toBe(200);expect(m.update).toHaveBeenCalledWith({where:{id:"order"},data:expect.objectContaining({status:"COMPLETED"})})});
 it("requires Kitchen collection before food can be served",async()=>{m.order.mockResolvedValue(order({items:[{destination:"KITCHEN"}]}));m.stages.mockResolvedValue([{action:"KITCHEN_STAGE",description:"READY"}]);expect((await POST(request())).status).toBe(400);expect(m.audit).not.toHaveBeenCalled();m.stages.mockResolvedValue([{action:"KITCHEN_STAGE",description:"COLLECTED"}]);expect((await POST(request())).status).toBe(200)});
 it("records Lounge drinks without a shift under the POS station and original server",async()=>{
  m.context.mockResolvedValue({user:{id:"lounge-pos",propertyId:"hotel",staffId:"LNG-01",permissions:["pos.login"]},shift:null});
  m.actor.mockResolvedValue(actor({user:{...actor().user,outlets:[{outletId:"outlet",outlet:{type:"LOUNGE"}}]},attribution:{verificationId:"proof-1",shiftId:null,posAccountId:"lounge-pos",posTerminal:"LNG-01",deviceId:"device"}}));
  m.order.mockResolvedValue(order({intendedPaymentPoint:"LOUNGE",items:[{destination:"LOUNGE"}]}));
  const response=await POST(request({action:"DRINK_READY"}));expect(response.status).toBe(200);
  expect(m.production).toHaveBeenCalledWith(expect.anything(),{id:"staff",propertyId:"hotel",stationAccountId:"lounge-pos",deviceId:"device"},{operationId:"40536423-4faf-4afe-88d6-726a73effe60",orderId:"order",department:"LOUNGE"});
  expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({userId:"staff",action:"DRINK_READY",after:expect.objectContaining({shiftId:null,terminal:"LNG-01"})})});
 });
});
