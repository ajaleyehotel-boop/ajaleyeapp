import { beforeEach,describe,expect,it,vi } from "vitest";
import { SignJWT } from "jose";

const mocks=vi.hoisted(()=>({find:vi.fn()}));
vi.mock("@/lib/prisma",()=>({prisma:{user:{findUnique:mocks.find}}}));

import { serviceActor } from "@/lib/staff-service-actor";

const secret="test-only-secret-at-least-thirty-two-characters";
const context={user:{id:"pos-1",staffId:"RCP-01",propertyId:"hotel-1",permissions:["pos.login"]}};
async function token(purpose:string,overrides:Record<string,unknown>={}){
 return new SignJWT({purpose,staffId:"staff-1",pinVersion:4,posAccountId:"pos-1",propertyId:"hotel-1",deviceId:"device-1",...overrides}).setProtectedHeader({alg:"HS256"}).setJti("proof-1").setIssuedAt().setExpirationTime("10m").sign(new TextEncoder().encode(secret));
}
const user={id:"staff-1",name:"Laundry Staff",active:true,role:"STAFF",propertyId:"hotel-1",transactionPinVersion:4,permissions:["laundry.manage"],outlets:[{outletId:"hotel-outlet",outlet:{type:"HOTEL"}}]};

describe("shift-free one-action service actor",()=>{
 beforeEach(()=>{vi.clearAllMocks();process.env.AUTH_SECRET=secret;mocks.find.mockResolvedValue(user)});
 it("authorizes an assigned employee without loading or retaining a shift",async()=>{const actor=await serviceActor(context as never,{verificationToken:await token("LAUNDRY"),deviceId:"device-1"},"LAUNDRY");expect(actor.shift).toBeNull();expect(actor.user.id).toBe("staff-1");expect(actor.attribution).toEqual({verificationId:"proof-1",shiftId:null,posAccountId:"pos-1",posTerminal:"RCP-01",deviceId:"device-1"})});
 it("keeps a manager scoped to assigned departments",async()=>{mocks.find.mockResolvedValue({...user,role:"MANAGER",outlets:[{outletId:"bar",outlet:{type:"BAR"}}]});await expect(serviceActor(context as never,{verificationToken:await token("LAUNDRY"),deviceId:"device-1"},"LAUNDRY")).rejects.toThrow("not assigned")});
 it("requires the exact POS, property, device, purpose and current PIN version",async()=>{for(const overrides of [{posAccountId:"other-pos"},{propertyId:"other-property"},{deviceId:"other-device"},{pinVersion:3}])await expect(serviceActor(context as never,{verificationToken:await token("LAUNDRY",overrides),deviceId:"device-1"},"LAUNDRY")).rejects.toThrow()});
 it("allows the original ordering permission at a registered payment terminal",async()=>{mocks.find.mockResolvedValue({...user,permissions:["order.create"],outlets:[{outletId:"restaurant",outlet:{type:"RESTAURANT"}}]});await expect(serviceActor(context as never,{verificationToken:await token("PAYMENT"),deviceId:"device-1"},"PAYMENT")).resolves.toMatchObject({shift:null,user:{id:"staff-1"}})});
 it("rejects a non-terminal payment context and shared station accounts",async()=>{mocks.find.mockResolvedValue({...user,permissions:["order.create"]});await expect(serviceActor({...context,user:{...context.user,staffId:"UNKNOWN"}} as never,{verificationToken:await token("PAYMENT"),deviceId:"device-1"},"PAYMENT")).rejects.toThrow("not assigned");for(const permission of ["pos.login","kitchen.station"]){mocks.find.mockResolvedValue({...user,permissions:[permission]});await expect(serviceActor(context as never,{verificationToken:await token("LAUNDRY"),deviceId:"device-1"},"LAUNDRY")).rejects.toThrow("not authorized")}});
});
