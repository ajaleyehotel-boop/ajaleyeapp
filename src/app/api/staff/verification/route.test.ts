import { beforeEach,describe,expect,it,vi } from "vitest";
import { jwtVerify } from "jose";
const mocks=vi.hoisted(()=>({context:vi.fn(),find:vi.fn(),assignments:vi.fn(),pinAttempt:vi.fn()}));
vi.mock("@/lib/staff-access",()=>({getStaffContext:mocks.context}));
vi.mock("@/lib/prisma",()=>({prisma:{user:{findFirst:mocks.find},userOutlet:{findMany:mocks.assignments}}}));
vi.mock("@/lib/staff-pin",()=>({fourDigitPin:/^\d{4}$/}));
vi.mock("@/lib/staff-pin-attempt",()=>({verifyStaffPinAttempt:mocks.pinAttempt}));
import { POST } from "./route";
const request=(body:unknown)=>new Request("http://localhost/api/staff/verification",{method:"POST",body:JSON.stringify(body)});
const credentials={staffId:"ST-024",pin:"0246",deviceId:"device-1"};
const employee={id:"staff-1",staffId:"ST-024",name:"Tunde",role:"MANAGER",propertyId:"hotel-1",transactionPinHash:"pin-hash",transactionPinVersion:3,pinFailedAttempts:0,pinLockedUntil:null,permissions:["order.create"]};
describe("per-action staff PIN identity",()=>{
 beforeEach(()=>{vi.clearAllMocks();process.env.AUTH_SECRET="test-only-secret-at-least-thirty-two-characters";mocks.context.mockResolvedValue({user:{id:"pos-1",staffId:"RCP-01",propertyId:"hotel-1"},allowed:["new"]});mocks.find.mockResolvedValue(employee);mocks.pinAttempt.mockResolvedValue({status:"VALID",pinVersion:3});mocks.assignments.mockResolvedValue([{outletId:"outlet-1",outlet:{type:"HOTEL"}}]);});
 it("requires an authenticated POS context",async()=>{mocks.context.mockResolvedValue(null);expect((await POST(request(credentials))).status).toBe(403);expect(mocks.find).not.toHaveBeenCalled()});
 it("rejects the old password payload and malformed PINs",async()=>{expect((await POST(request({staffId:"ST-024",password:"staff-password",deviceId:"device-1"}))).status).toBe(400);expect((await POST(request({...credentials,pin:"246"}))).status).toBe(400)});
 it("rejects an incorrect PIN after the shared atomic PIN check",async()=>{mocks.pinAttempt.mockResolvedValue({status:"INVALID"});expect((await POST(request(credentials))).status).toBe(403);expect(mocks.pinAttempt).toHaveBeenCalledWith("staff-1","0246")});
 it("returns a temporary-unavailable response for an atomically locked PIN",async()=>{mocks.pinAttempt.mockResolvedValue({status:"LOCKED"});expect((await POST(request(credentials))).status).toBe(429)});
 it("rejects a shared POS account as the order taker",async()=>{mocks.find.mockResolvedValue({...employee,id:"pos-1",permissions:["pos.login"]});expect((await POST(request(credentials))).status).toBe(403)});
 it("does not require a shift for an order transaction",async()=>{expect((await POST(request(credentials))).status).toBe(200)});
 it("rejects a staff member without an outlet assignment",async()=>{mocks.assignments.mockResolvedValue([]);expect((await POST(request(credentials))).status).toBe(403)});
 it("keeps manager reservation authority scoped to its permissions",async()=>{mocks.context.mockResolvedValue({user:{id:"pos-1",propertyId:"hotel-1"},allowed:["new","reception"]});expect((await POST(request({...credentials,purpose:"RECEPTION"}))).status).toBe(403)});
 it("allows a non-kitchen employee to cover Reception without a Hotel assignment",async()=>{
  mocks.context.mockResolvedValue({user:{id:"pos-1",staffId:"RCP-01",propertyId:"hotel-1"},allowed:["reception"]});
  mocks.find.mockResolvedValue({...employee,role:"STAFF"});
  expect((await POST(request({...credentials,purpose:"RECEPTION"}))).status).toBe(200);
  expect(mocks.assignments).not.toHaveBeenCalled();
 });
 it("rejects Kitchen employees even when they have a legacy order permission",async()=>{
  mocks.find.mockResolvedValue({...employee,role:"STAFF",permissions:["order.create","kitchen.record_production"]});
  expect((await POST(request(credentials))).status).toBe(403);
 });
 it("issues a distinct reception proof without a shift",async()=>{mocks.context.mockResolvedValue({user:{id:"pos-1",staffId:"RCP-01",propertyId:"hotel-1"},allowed:["reception"]});mocks.find.mockResolvedValue({...employee,id:"reception-1",staffId:"ST-011",name:"Reception Staff",permissions:["reservation.manage"]});const response=await POST(request({...credentials,purpose:"RECEPTION"}));expect(response.status).toBe(200);const {token}=await response.json();const {payload}=await jwtVerify(token,new TextEncoder().encode(process.env.AUTH_SECRET));expect(payload).toMatchObject({purpose:"RECEPTION",staffId:"reception-1",shiftId:"",pinVersion:3})});
 it("issues shift-free laundry, task and payment proofs with scoped permissions and assignments",async()=>{
  for(const entry of [
   {purpose:"LAUNDRY",section:"laundry",permissions:["laundry.manage"],type:"HOTEL"},
   {purpose:"TASK",section:"home",permissions:["task.execute"],type:"LOUNGE"},
   {purpose:"PAYMENT",section:"pos",permissions:["order.create"],type:"RESTAURANT"},
  ] as const){mocks.context.mockResolvedValue({user:{id:"pos-1",staffId:"RCP-01",propertyId:"hotel-1"},allowed:[entry.section]});mocks.find.mockResolvedValue({...employee,permissions:[...entry.permissions]});mocks.assignments.mockResolvedValue([{outletId:"outlet-1",outlet:{type:entry.type}}]);const response=await POST(request({...credentials,purpose:entry.purpose}));expect(response.status,entry.purpose).toBe(200);const {token}=await response.json();expect((await jwtVerify(token,new TextEncoder().encode(process.env.AUTH_SECRET))).payload.shiftId).toBe("")}
 });
 it("rejects hall verification at staff stations",async()=>{expect((await POST(request({...credentials,purpose:"HALL"}))).status).toBe(400);expect(mocks.find).not.toHaveBeenCalled()});
 it("rejects a department proof when the outlet assignment is for another service",async()=>{mocks.context.mockResolvedValue({user:{id:"pos-1",staffId:"RCP-01",propertyId:"hotel-1"},allowed:["laundry"]});mocks.find.mockResolvedValue({...employee,permissions:["laundry.manage"]});mocks.assignments.mockResolvedValue([{outletId:"bar",outlet:{type:"BAR"}}]);expect((await POST(request({...credentials,purpose:"LAUNDRY"}))).status).toBe(403)});
 it("rejects shared POS and Kitchen Station accounts as individual actors",async()=>{for(const permission of ["pos.login","kitchen.station"]){mocks.find.mockResolvedValue({...employee,permissions:[permission]});expect((await POST(request(credentials))).status).toBe(403)}});
 it("rejects Kitchen verification at every shared POS",async()=>{mocks.context.mockResolvedValue({user:{id:"pos-1",staffId:"RCP-01",propertyId:"hotel-1"},allowed:["kitchen"]});const response=await POST(request({...credentials,purpose:"KITCHEN"}));expect(response.status).toBe(403);expect(await response.json()).toEqual({error:"Kitchen production is available only in the dedicated Kitchen Station app."});expect(mocks.find).not.toHaveBeenCalled()});
 it("binds a short-lived shift-free token to the employee, PIN version, POS and device",async()=>{const response=await POST(request(credentials));expect(response.status).toBe(200);const body=await response.json();const {payload}=await jwtVerify(body.token,new TextEncoder().encode(process.env.AUTH_SECRET));expect(payload).toMatchObject({staffId:"staff-1",pinVersion:3,posAccountId:"pos-1",shiftId:"",propertyId:"hotel-1",deviceId:"device-1"});expect(payload.jti).toBeTruthy();expect(payload.exp!-payload.iat!).toBe(600);expect(body.staff).toMatchObject({id:"staff-1",name:"Tunde"});expect(JSON.stringify(body)).not.toContain("0246")});
});
