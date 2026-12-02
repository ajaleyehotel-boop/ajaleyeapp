import { beforeEach,describe,expect,it,vi } from "vitest";
import { SignJWT } from "jose";

const mocks=vi.hoisted(()=>({find:vi.fn()}));
vi.mock("@/lib/prisma",()=>({prisma:{user:{findUnique:mocks.find}}}));

import { staffTaskActor } from "@/lib/staff-task-actor";

const secret="test-only-secret-at-least-thirty-two-characters";
const context={user:{id:"pos-1",propertyId:"hotel-1"}} as never;
async function proof(overrides:Record<string,unknown>={}){return new SignJWT({purpose:"TASK",staffId:"staff-1",pinVersion:2,posAccountId:"pos-1",propertyId:"hotel-1",deviceId:"device-1",...overrides}).setProtectedHeader({alg:"HS256"}).setJti("task-proof").setIssuedAt().setExpirationTime("10m").sign(new TextEncoder().encode(secret))}
const employee={id:"staff-1",active:true,role:"STAFF",propertyId:"hotel-1",transactionPinVersion:2,permissions:["task.execute","laundry.manage"],outlets:[{outletId:"hotel"}]};

describe("shift-free task actor",()=>{
 beforeEach(()=>{vi.clearAllMocks();process.env.AUTH_SECRET=secret;mocks.find.mockResolvedValue(employee)});
 it("uses durable outlet assignments without an active shift",async()=>{await expect(staffTaskActor(context,{verificationToken:await proof(),deviceId:"device-1"})).resolves.toMatchObject({verificationId:"task-proof",outletIds:["hotel"],user:{id:"staff-1"}})});
 it("rejects missing assignments and shared station identities",async()=>{mocks.find.mockResolvedValue({...employee,outlets:[]});await expect(staffTaskActor(context,{verificationToken:await proof(),deviceId:"device-1"})).rejects.toThrow("STAFF_VERIFICATION_REQUIRED");for(const permission of ["pos.login","kitchen.station"]){mocks.find.mockResolvedValue({...employee,permissions:["task.execute",permission]});await expect(staffTaskActor(context,{verificationToken:await proof(),deviceId:"device-1"})).rejects.toThrow("STAFF_VERIFICATION_REQUIRED")}});
});
