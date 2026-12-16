import { beforeEach,describe,expect,it,vi } from "vitest";
import { SignJWT } from "jose";
import type { StaffContext } from "./staff-access";
const m=vi.hoisted(()=>({user:vi.fn(),shift:vi.fn(),assignment:vi.fn()}));
vi.mock("@/lib/prisma",()=>({prisma:{user:{findUnique:m.user},shift:{findFirst:m.shift},userOutlet:{findFirst:m.assignment}}}));
import { verifiedReceptionActor } from "./staff-transaction-actor";
const context={user:{id:"pos-1",propertyId:"hotel-1"}} as StaffContext;
async function token(claims:Record<string,unknown>={}){return new SignJWT({purpose:"RECEPTION",staffId:"employee-1",shiftId:"shift-1",propertyId:"hotel-1",posAccountId:"pos-1",deviceId:"device-1",pinVersion:2,...claims}).setProtectedHeader({alg:"HS256"}).setIssuedAt().setExpirationTime("10m").setJti("verification-1").sign(new TextEncoder().encode(process.env.AUTH_SECRET))}
describe("reservation staff authorization",()=>{
 beforeEach(()=>{vi.clearAllMocks();process.env.AUTH_SECRET="test-secret-at-least-thirty-two-characters-long";m.user.mockResolvedValue({id:"employee-1",active:true,role:"STAFF",propertyId:"hotel-1",transactionPinVersion:2,permissions:["reservation.manage"],outlets:[{outletId:"reception",outlet:{type:"HOTEL"}}]});m.shift.mockResolvedValue(null);m.assignment.mockResolvedValue(null);});
 it("returns the employee rather than the POS identity",async()=>{const actor=await verifiedReceptionActor(context,await token(),"device-1");expect(actor.user.id).toBe("employee-1");expect(actor.verificationId).toBe("verification-1")});
 it("rejects tokens for other service types",async()=>{await expect(verifiedReceptionActor(context,await token({purpose:"ORDER"}),"device-1")).rejects.toThrow();expect(m.user).not.toHaveBeenCalled()});
 it("rejects other POS centres and devices",async()=>{await expect(verifiedReceptionActor(context,await token({posAccountId:"other-pos"}),"device-1")).rejects.toThrow();await expect(verifiedReceptionActor(context,await token(),"other-device")).rejects.toThrow()});
 it("rejects a proof issued before the PIN was reset",async()=>{await expect(verifiedReceptionActor(context,await token({pinVersion:1}),"device-1")).rejects.toThrow()});
 it("rejects disabled staff and lost permissions",async()=>{m.user.mockResolvedValue({active:false});await expect(verifiedReceptionActor(context,await token(),"device-1")).rejects.toThrow();m.user.mockResolvedValue({active:true,propertyId:"hotel-1",permissions:["order.create"]});await expect(verifiedReceptionActor(context,await token(),"device-1")).rejects.toThrow()});
 it("allows a non-kitchen employee from the Bar to cover Reception",async()=>{await expect(verifiedReceptionActor(context,await token(),"device-1")).resolves.toMatchObject({user:{id:"employee-1"}});m.user.mockResolvedValue({id:"employee-1",active:true,role:"STAFF",propertyId:"hotel-1",transactionPinVersion:2,permissions:["order.create"],outlets:[{outletId:"bar",outlet:{type:"BAR"}}]});await expect(verifiedReceptionActor(context,await token(),"device-1")).resolves.toMatchObject({user:{id:"employee-1"}})});
});
