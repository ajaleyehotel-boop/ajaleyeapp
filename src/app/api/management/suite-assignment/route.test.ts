import {beforeEach,describe,expect,it,vi} from "vitest";

const m=vi.hoisted(()=>({
  authorize:vi.fn(),reservation:vi.fn(),room:vi.fn(),update:vi.fn(),audit:vi.fn(),
}));
vi.mock("@/lib/authorization",()=>({
  requireManagerOperationalAccess:m.authorize,
  authorizationStatus:(error:Error)=>error.message==="FORBIDDEN"?403:null,
}));
vi.mock("@/lib/prisma",()=>({
  prisma:{$transaction:(run:(tx:unknown)=>unknown)=>run({
    reservation:{findFirst:m.reservation,updateMany:m.update},
    room:{findFirst:m.room},auditLog:{create:m.audit},
  })},
}));
import {POST} from "./route";

const request=()=>new Request("https://hotel.example/api/management/suite-assignment",{
  method:"POST",body:JSON.stringify({reservationId:"stay",roomId:"suite"}),
});

describe("suite assignment",()=>{
  beforeEach(()=>{
    vi.resetAllMocks();
    m.authorize.mockResolvedValue({id:"manager",propertyId:"hotel"});
    m.reservation.mockResolvedValueOnce({
      id:"stay",roomId:"old-room",version:2,reference:"RES-01",room:{outletId:"outlet"},
      checkInAt:new Date("2026-12-15"),checkOutAt:new Date("2026-12-16"),
    });
    m.room.mockResolvedValue({id:"suite",number:"119"});
    m.update.mockResolvedValue({count:1});
  });

  it("moves a confirmed reservation to a suite within its own hotel",async()=>{
    const response=await POST(request());
    expect(await response.json()).toEqual({room:"119"});
    expect(m.room).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({
      outlet:{propertyId:"hotel",type:"HOTEL"},outletId:"outlet",roomType:{name:"Suite"},
    })}));
    expect(m.update).toHaveBeenCalledWith({
      where:{id:"stay",version:2,status:"CONFIRMED"},data:{roomId:"suite",version:{increment:1}},
    });
  });

  it("rejects an overlap without changing the reservation",async()=>{
    m.reservation.mockResolvedValueOnce({id:"other-reservation"});
    expect((await POST(request())).status).toBe(409);
    expect(m.update).not.toHaveBeenCalled();
  });

  it("rejects access outside owner and manager permissions",async()=>{
    m.authorize.mockRejectedValue(Error("FORBIDDEN"));
    expect((await POST(request())).status).toBe(403);
    expect(m.reservation).not.toHaveBeenCalled();
  });
});
