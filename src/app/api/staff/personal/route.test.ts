import {beforeEach,describe,expect,it,vi} from "vitest";
const { listOrderDebtors } = vi.hoisted(() => ({ listOrderDebtors: vi.fn().mockResolvedValue([]) }));
vi.mock("@/lib/order-debtors", () => ({ listOrderDebtors }));
const m=vi.hoisted(()=>({context:vi.fn(),actor:vi.fn(),remaining:vi.fn(),tx:vi.fn(),used:vi.fn(),update:vi.fn(),shiftCreate:vi.fn(),orderCount:vi.fn()}));
vi.mock("@/lib/staff-access",()=>({getStaffContext:m.context}));vi.mock("@/lib/staff-service-actor",()=>({serviceActor:m.actor}));vi.mock("@/lib/staff-remaining",()=>({remainingData:m.remaining}));vi.mock("@/lib/prisma",()=>({prisma:{$transaction:m.tx}}));
vi.mock("@/lib/staff-activity-report", () => ({ staffActivityReport: vi.fn().mockResolvedValue({}) }));
import {POST} from "./route";
const request=(extra:Record<string,unknown>={})=>new Request("http://localhost/api/staff/personal",{method:"POST",body:JSON.stringify({verificationToken:"proof",deviceId:"device",action:"READ_DEBTS",...extra})});
describe("personal staff scope without shift authorization",()=>{
 beforeEach(()=>{vi.clearAllMocks();m.context.mockResolvedValue({user:{id:"pos-1",staffId:"RCP-01",propertyId:"hotel"},allowed:["profile","debtors"]});m.actor.mockResolvedValue({user:{id:"staff-1",permissions:["debtor.view"],outlets:[{outletId:"hotel",outlet:{type:"HOTEL"}}]},shift:null,verificationId:"proof-1",attribution:{verificationId:"proof-1"}});m.remaining.mockResolvedValue({debts:[]});m.used.mockResolvedValue(null);m.tx.mockImplementation(async fn=>fn({auditLog:{findFirst:m.used},user:{update:m.update},shift:{create:m.shiftCreate},order:{count:m.orderCount}}));});
 it("rejects anonymous access before reading personal data",async()=>{m.context.mockResolvedValue(null);expect((await POST(request())).status).toBe(403);expect(m.remaining).not.toHaveBeenCalled()});
 it("rejects unverified employee access",async()=>{m.actor.mockRejectedValue(Error("Verify again"));expect((await POST(request())).status).toBe(403);expect(m.remaining).not.toHaveBeenCalled()});
 it("does not reveal customer balances to an employee assigned to another department",async()=>{m.actor.mockResolvedValue({user:{permissions:["debtor.view"],outlets:[{outletId:"bar",outlet:{type:"BAR"}}]},shift:null});expect((await POST(request())).status).toBe(403);expect(m.remaining).not.toHaveBeenCalled()});
 it("loads debt proposals for an authorized Reception employee without a shift",async()=>{expect((await POST(request())).status).toBe(200);expect(m.remaining).toHaveBeenCalledWith("debtors",expect.anything(),true)});
 it("allows authorized Reception access to checkout debts within the signed-in property",async()=>{
  const response=await POST(request({action:"READ_ORDER_DEBTS",staffId:"another-employee",propertyId:"another-hotel"}));
  expect(response.status).toBe(200);
  expect(listOrderDebtors).toHaveBeenCalledWith("hotel","staff-1",true);
  expect(response.headers.get("cache-control")).toContain("no-store");
 });
 it("keeps checkout debts outside the personal scope of other stations",async()=>{
  m.context.mockResolvedValue({user:{id:"pos-2",staffId:"BAR-01",propertyId:"hotel"},allowed:["debtors"]});
  const response=await POST(request({action:"READ_ORDER_DEBTS"}));
  expect(response.status).toBe(200);
  expect(listOrderDebtors).toHaveBeenCalledWith("hotel","staff-1");
 });
 it("retires both shift API actions",async()=>{for(const action of ["START_SHIFT","CLOSE_SHIFT"]){const response=await POST(request({action,pending:0}));expect(response.status).toBe(400);expect(await response.json()).toEqual({error:"Shifts are no longer used. Verify the responsible staff member for each action."})}expect(m.actor).not.toHaveBeenCalled();expect(m.orderCount).not.toHaveBeenCalled();expect(m.shiftCreate).not.toHaveBeenCalled()});
 it("does not change a password without the current password",async()=>{expect((await POST(request({action:"PASSWORD",newPassword:"not-a-real-account-password"}))).status).toBe(400);expect(m.update).not.toHaveBeenCalled()});
});
