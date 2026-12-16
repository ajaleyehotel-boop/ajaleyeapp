import {beforeEach,describe,expect,it,vi} from "vitest";

const mocks=vi.hoisted(()=>({
 context:vi.fn(),actor:vi.fn(),findOrder:vi.fn(),update:vi.fn(),
 usedProof:vi.fn(),audit:vi.fn(),event:vi.fn(),
}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/staff-access",()=>({getStaffContext:mocks.context}));
vi.mock("@/lib/staff-service-actor",()=>({serviceActor:mocks.actor}));
vi.mock("@/lib/prisma",()=>({prisma:{$transaction:async(fn:(tx:unknown)=>unknown)=>fn({
 order:{findFirst:mocks.findOrder,update:mocks.update},
 auditLog:{findFirst:mocks.usedProof,create:mocks.audit},
 operationalEvent:{create:mocks.event},
})}}));
import {POST} from "./route";

const order={reference:"ORD-GUEST",status:"OPEN",staffId:"assigned",items:[{destination:"KITCHEN"},{destination:"KITCHEN"},{destination:"INDOOR_BAR"}],productionTickets:[]};
const request=()=>new Request("https://hotel.example/api/staff/guest-orders",{
 method:"POST",body:JSON.stringify({orderId:"room-order",verificationToken:"proof",deviceId:"device"}),
});

describe("Reception forwards guest orders",()=>{
 beforeEach(()=>{
  vi.resetAllMocks();
  mocks.context.mockResolvedValue({allowed:["reception"],user:{propertyId:"hotel"}});
  mocks.actor.mockResolvedValue({user:{id:"employee"},verificationId:"proof-id",attribution:{verificationId:"proof-id"}});
  mocks.findOrder.mockResolvedValue(order);
 });

 it("creates one ticket for each department and records the attending employee",async()=>{
  expect((await POST(request())).status).toBe(200);
  expect(mocks.actor).toHaveBeenCalledWith(expect.anything(),expect.anything(),"RECEPTION");
  expect(mocks.findOrder).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({outlet:{propertyId:"hotel",type:"HOTEL"}})}));
  expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({
   staffId:"employee",status:"SENT_TO_KITCHEN",productionTickets:{create:[
    expect.objectContaining({department:"KITCHEN",propertyId:"hotel"}),
    expect.objectContaining({department:"INDOOR_BAR",propertyId:"hotel"}),
   ]},
  })}));
  expect(mocks.event).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({eventType:"GUEST_ORDER_FORWARDED",targetDepartment:"RECEPTION"})}));
 });

 it("leaves a drinks-only order open and creates just the bar ticket",async()=>{
  mocks.findOrder.mockResolvedValue({...order,items:[{destination:"INDOOR_BAR"}]});
  expect((await POST(request())).status).toBe(200);
  expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({
   status:"OPEN", productionTickets:{create:[expect.objectContaining({department:"INDOOR_BAR"})]},
  })}));
 });

 it("handles a retry without making duplicate tickets",async()=>{
  mocks.findOrder.mockResolvedValue({...order,productionTickets:[{id:"ticket"}]});
  expect((await POST(request())).status).toBe(200);
  expect(mocks.update).not.toHaveBeenCalled();
 });

 it("requires the designated station and a valid individual proof",async()=>{
  mocks.context.mockResolvedValueOnce({allowed:["orders"],user:{propertyId:"hotel"}});
  expect((await POST(request())).status).toBe(403);
  mocks.actor.mockRejectedValueOnce(Error("Bad proof"));
  expect((await POST(request())).status).toBe(403);
  expect(mocks.findOrder).not.toHaveBeenCalled();
 });
});
