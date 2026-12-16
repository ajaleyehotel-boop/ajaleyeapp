import { describe,expect,it,vi } from "vitest";

const db=vi.hoisted(()=>({ outlet:vi.fn(),types:vi.fn(),rooms:vi.fn(),reservations:vi.fn(),count:vi.fn() }));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/authorization",()=>({requireOwnerFinancialAccess:async()=>({propertyId:"hotel-property"})}));
vi.mock("@/lib/prisma",()=>({prisma:{
 outlet:{findFirst:db.outlet},roomType:{findMany:db.types},room:{findMany:db.rooms},
 reservation:{findMany:db.reservations,count:db.count},
}}));
import { getReservationsOverview } from "./reservations";

describe("owner reservation filters",()=>{
 it("combines an exact Lagos check-in day with room type, status and guest search across pages",async()=>{
  db.outlet.mockResolvedValue({id:"hotel-outlet"});
  db.types.mockResolvedValue([{id:"suite",name:"Suite"}]);
  db.rooms.mockResolvedValue([]);
  db.reservations.mockResolvedValue([]);
  db.count.mockResolvedValue(150);
  const result=await getReservationsOverview({date:"2026-12-06",q:"Guest",status:"CONFIRMED",roomType:"suite",page:2});
  expect(result).toMatchObject({connected:true,total:150,page:2,pages:2,pageOffset:100});
  const where=expect.objectContaining({
   room:expect.objectContaining({outletId:"hotel-outlet",roomTypeId:"suite"}),
   status:"CONFIRMED",
   checkInAt:{gte:new Date("2026-12-05T23:00:00Z"),lt:new Date("2026-12-06T23:00:00Z")},
   OR:expect.arrayContaining([{guest:{name:{contains:"Guest",mode:"insensitive"}}}]),
  });
  expect(db.count).toHaveBeenCalledWith({where});
  expect(db.reservations).toHaveBeenCalledWith(expect.objectContaining({where,skip:100,take:100}));
 });
});
