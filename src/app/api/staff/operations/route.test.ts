import {beforeEach,describe,expect,it,vi} from "vitest";

const m=vi.hoisted(()=>({
  order:vi.fn(),findAudit:vi.fn(),stages:vi.fn(),createAudit:vi.fn(),
  closeTickets:vi.fn(),served:vi.fn(),update:vi.fn(),payments:vi.fn(),
}));
vi.mock("@/lib/staff-access",()=>({getStaffContext:async()=>({
  user:{id:"station",staffId:"RCP-01",propertyId:"hotel",permissions:["pos.login"]},
})}));
vi.mock("@/lib/staff-service-actor",()=>({serviceActor:async()=>({
  user:{id:"employee",outlets:[{outletId:"reception",outlet:{type:"HOTEL"}}]},attribution:{verificationId:"proof"},
})}));
vi.mock("@/lib/ingredient-yields",()=>({trackServedIngredients:m.served}));
vi.mock("@/lib/discrepancy-detector",()=>({detectOperationalDiscrepancies:async()=>({})}));
vi.mock("@/lib/prisma",()=>({prisma:{$transaction:(run:(tx:unknown)=>unknown)=>run({
  order:{findFirst:m.order,update:m.update},auditLog:{findFirst:m.findAudit,findUnique:async()=>null,findMany:m.stages,create:m.createAudit},
  productionTicket:{updateMany:m.closeTickets},payment:{findMany:m.payments},refund:{findMany:async()=>[]},
})}}));
import {POST} from "./route";

const send=(action:string)=>POST(new Request("https://hotel.example/api/staff/operations",{
  method:"POST",body:JSON.stringify({
    action,orderId:"order",deviceId:"device",verificationToken:"proof",
    eventId:"fb241644-17a7-4d24-92b3-350c38c12bda",
  }),
}));

describe("service after payment",()=>{
  beforeEach(()=>{
    vi.resetAllMocks();
    m.order.mockResolvedValue({
      id:"order",outletId:"reception",staffId:"employee",intendedPaymentPoint:"RECEPTION",status:"COMPLETED",
      items:[{destination:"KITCHEN"},{destination:"INDOOR_BAR"},{destination:"LOUNGE"}],
    });
    m.stages.mockResolvedValue([{action:"KITCHEN_STAGE",description:"COLLECTED"},{action:"DRINK_READY"}]);
  });

  it("records delivery and ingredient usage without changing the paid completion timestamp",async()=>{
    expect((await send("SERVE")).status).toBe(200);
    expect(m.served).toHaveBeenCalledOnce();
    expect(m.update).not.toHaveBeenCalled();
    expect(m.createAudit).toHaveBeenCalledWith({data:expect.objectContaining({action:"MARK_SERVED"})});
  });

  it.each([["paid",650000n,true],["part paid",200000n,false]] as const)(
    "makes the %s order complete only when service and payment are both recorded",
    async (_label,amountMinor,orderCompleted)=>{
      const order=await m.order();
      m.order.mockResolvedValue({...order,status:"READY",totalMinor:650000n});
      m.payments.mockResolvedValue([{method:"CASH",status:"RECORDED",amountMinor,refunds:[]}]);
      const response=await send("SERVE");
      expect(await response.json()).toMatchObject({orderCompleted});
      expect(m.update).toHaveBeenCalledTimes(orderCompleted?1:0);
    },
  );

  it("closes Reception drink tickets directly and keeps food service separate",async()=>{
    m.stages.mockResolvedValue([{action:"KITCHEN_STAGE",description:"COLLECTED"}]);
    expect((await send("SERVE")).status).toBe(400);
    expect(m.served).not.toHaveBeenCalled();
    expect((await send("DRINK_READY")).status).toBe(200);
    expect(m.closeTickets).toHaveBeenCalledWith({
      where:{orderId:"order",propertyId:"hotel",department:{in:["INDOOR_BAR","LOUNGE"]},status:{not:"COLLECTED"}},
      data:{status:"COLLECTED",version:{increment:1}},
    });
    expect(m.createAudit).not.toHaveBeenCalledWith({data:expect.objectContaining({action:"MARK_SERVED"})});
  });

  it("returns a retry message if the service ticket changed", async () => {
    m.closeTickets.mockRejectedValueOnce(new Error("PRODUCTION_TICKET_CHANGED"));
    const response = await send("DRINK_READY");
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "The order changed. Refresh and verify again.",
    });
    expect(m.createAudit).not.toHaveBeenCalled();
  });
});
