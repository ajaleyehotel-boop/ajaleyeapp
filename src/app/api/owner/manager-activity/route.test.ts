import { beforeEach, expect, it, vi } from "vitest";

const mocks=vi.hoisted(()=>({owner:vi.fn(),findMany:vi.fn()}));
vi.mock("@/lib/authorization",()=>({
  requireOwnerFinancialAccess:mocks.owner,
  authorizationStatus:(error:Error)=>error.message==="denied"?403:null,
}));
vi.mock("@/lib/prisma",()=>({prisma:{auditLog:{findMany:mocks.findMany}}}));
import { GET } from "./route";

beforeEach(()=>vi.resetAllMocks());

it("loads only the owner property and prefers the recorded manager name",async()=>{
  mocks.owner.mockResolvedValue({propertyId:"property"});
  mocks.findMany.mockResolvedValue([{id:"change",actorName:"Recorded Manager",actorRole:"MANAGER",
    user:{name:"Current Name",role:"STAFF"},module:"Inventory",description:"Updated rice",
    createdAt:new Date("2026-12-15T12:00:00Z")}]);
  const response=await GET();
  expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
    take:5,where:expect.objectContaining({propertyId:"property",OR:expect.arrayContaining([{actorRole:"MANAGER"}])}),
  }));
  expect(await response.json()).toMatchObject({changes:[{actor:"Modified by Manager · Recorded Manager"}]});
});

it("rejects non-owners before looking up records",async()=>{
  mocks.owner.mockRejectedValue(new Error("denied"));
  expect((await GET()).status).toBe(403);
  expect(mocks.findMany).not.toHaveBeenCalled();
});
