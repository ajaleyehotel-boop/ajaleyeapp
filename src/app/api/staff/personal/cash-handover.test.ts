import {beforeEach,describe,expect,it,vi} from "vitest";
const m=vi.hoisted(()=>({context:vi.fn(),actor:vi.fn(),used:vi.fn(),shift:vi.fn(),update:vi.fn(),handover:vi.fn(),audit:vi.fn(),notify:vi.fn(),count:vi.fn(),payments:vi.fn(),moves:vi.fn()}));
vi.mock("@/lib/staff-access",()=>({getStaffContext:m.context}));
vi.mock("@/lib/staff-service-actor",()=>({serviceActor:m.actor}));
vi.mock("@/lib/staff-remaining",()=>({remainingData:vi.fn()}));
vi.mock("@/lib/prisma",()=>({prisma:{$transaction:async(fn:(tx:unknown)=>unknown)=>fn({auditLog:{findFirst:m.used,create:m.audit},shift:{findFirst:m.shift,updateMany:m.update},cashHandover:{create:m.handover},notification:{create:m.notify},order:{count:m.count},payment:{findMany:m.payments},cashMovement:{findMany:m.moves}})}}));
import {POST} from "./route";
const request=(data:Record<string,unknown>={})=>new Request("http://localhost/api/staff/personal",{method:"POST",body:JSON.stringify({verificationToken:"proof",deviceId:"device",action:"CONFIRM_HANDOVER",id:"shift-1",cash:10000,...data})});
describe("cash handover independent manager confirmation",()=>{
 beforeEach(()=>{vi.clearAllMocks();m.context.mockResolvedValue({user:{id:"pos",staffId:"RCP-01",propertyId:"hotel"},allowed:["profile"]});m.actor.mockResolvedValue({user:{id:"manager-1",role:"MANAGER",permissions:[],outlets:[]},shift:null,verificationId:"proof",attribution:{verificationId:"proof"}});m.used.mockImplementation(async (q:{where:{action?:string}})=>q.where.action==="CLOSE_SHIFT"?{after:{expectedCashMinor:10000}}:null);m.shift.mockResolvedValue({id:"shift-1",userId:"staff-1",closingCashMinor:10000});m.update.mockResolvedValue({count:1});m.count.mockResolvedValue(0);m.payments.mockResolvedValue([]);m.moves.mockResolvedValue([]);});
 it("does not let regular staff confirm cash receipt",async()=>{m.actor.mockResolvedValue({user:{id:"staff-1",role:"STAFF",permissions:[],outlets:[]},shift:null,verificationId:"proof",attribution:{}});expect((await POST(request())).status).toBe(400);expect(m.update).not.toHaveBeenCalled()});
 it("prevents a manager confirming their own submission",async()=>{m.shift.mockResolvedValue({id:"shift-1",userId:"manager-1",closingCashMinor:10000});expect((await POST(request())).status).toBe(400);expect(m.update).not.toHaveBeenCalled()});
 it("requires an explanation for shortage",async()=>{expect((await POST(request({cash:9000}))).status).toBe(400);expect(m.update).not.toHaveBeenCalled()});
 it("denies a manager when no authoritative handover assignment exists",async()=>{expect((await POST(request())).status).toBe(400);expect(m.update).not.toHaveBeenCalled();expect(m.audit).not.toHaveBeenCalled()});
 it("does not infer assignment from matching property and manager role",async()=>{expect((await POST(request({cash:9000,text:"Counted twice and confirmed short"}))).status).toBe(400);expect(m.update).not.toHaveBeenCalled()});
 it("keeps historical cash handovers read-only and refuses new shift closes",async()=>{const response=await POST(request({action:"CLOSE_SHIFT",pending:0}));expect(response.status).toBe(400);expect(await response.json()).toEqual({error:"Shifts are no longer used. Verify the responsible staff member for each action."});expect(m.update).not.toHaveBeenCalled();expect(m.handover).not.toHaveBeenCalled();expect(m.audit).not.toHaveBeenCalled()});
});
