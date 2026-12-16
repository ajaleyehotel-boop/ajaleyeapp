import {beforeEach,describe,expect,it,vi} from "vitest";
const {db,outlets}=vi.hoisted(()=>({db:{findFirst:vi.fn(),findMany:vi.fn()},outlets:{findMany:vi.fn()}}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/prisma",()=>({prisma:{operationalEvent:db,userOutlet:outlets}}));
import {kitchenEventPage,managerEventPage,ownerEventPage,staffEventPage} from "@/lib/operational-event-access";

const account={id:"manager-1",role:"MANAGER",propertyId:"property-1",active:true,permissions:["task.review"],staffId:"MGR-1",name:"Manager"} as const;
const context={user:{id:"staff-1",name:"Lounge POS",staffId:"LNG-01",propertyId:"property-1",permissions:["pos.login"]},shift:null,allowed:[],operationalAllowed:[],preview:false,clarifications:0,hasPin:false} as never;
const calls=()=>JSON.stringify(db.findMany.mock.calls,(_key,value)=>typeof value==="bigint"?value.toString():value);

describe("durable operational event access",()=>{
 beforeEach(()=>{vi.clearAllMocks();db.findFirst.mockResolvedValue({sequence:8n});db.findMany.mockResolvedValue([]);outlets.findMany.mockResolvedValue([{outletId:"outlet-1",outlet:{type:"LOUNGE"}}])});
 it("coordinates an initial snapshot without pretending events were replayed",async()=>{expect(await managerEventPage(account as never,null)).toMatchObject({cursor:"8",events:[],resetRequired:true})});
 it("scopes manager polling by property, delegated permission and targeted manager",async()=>{await managerEventPage(account as never,"8");expect(db.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{AND:[expect.objectContaining({propertyId:"property-1",audience:"MANAGER"}),{sequence:{gt:8n}}]}}));expect(calls()).toContain("task.review");expect(calls()).toContain("manager-1")});
 it("isolates staff signals to the employee or current outlet",async()=>{await staffEventPage(context,"8");expect(calls()).toContain("staff-1");expect(calls()).toContain("outlet-1");expect(calls()).not.toContain("outlet-2")});
 it("delivers property-wide catalogue invalidations to every staff portal without exposing another property",async()=>{await staffEventPage(context,"8");expect(db.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{AND:[expect.objectContaining({propertyId:"property-1",audience:"STAFF",OR:expect.arrayContaining([{targetEmployeeId:null,targetOutletId:null,targetDepartment:null}])}),{sequence:{gt:8n}}]}}))});
 it("delivers outlet invalidations to a shared POS without granting property-wide events",async()=>{outlets.findMany.mockResolvedValue([{outletId:"outlet-1",outlet:{type:"HOTEL"}}]);const posContext={user:{id:"pos-1",name:"Reception POS",staffId:"RCP-01",propertyId:"property-1",permissions:["pos.login"]},shift:null,allowed:[],operationalAllowed:[],preview:false,clarifications:0,hasPin:false};await staffEventPage(posContext as never,"8");expect(calls()).toContain("pos-1");expect(calls()).toContain("outlet-1");expect(calls()).not.toContain("outlet-2")});
 it("isolates Kitchen updates to the station property and Kitchen department",async()=>{await kitchenEventPage({station:{id:"station-1",propertyId:"property-1"}},"8");expect(calls()).toContain("station-1");expect(calls()).toContain("KITCHEN");expect(calls()).toContain("property-1");expect(calls()).not.toContain("outlet-2")});
 it("keeps owner financial invalidations on the separate owner audience",async()=>{await ownerEventPage({...account,role:"OWNER"} as never,"8",true);expect(calls()).toContain("OWNER_FINANCIAL")});
 it("requires a full authorized refresh when a cursor predates retained events",async()=>{db.findFirst.mockResolvedValueOnce({sequence:10n}).mockResolvedValueOnce({sequence:20n});expect(await managerEventPage(account as never,"2")).toMatchObject({cursor:"20",events:[],resetRequired:true})});
 it("polls both owner audiences in one property-scoped query without looking up the newest event",async()=>{
  await ownerEventPage({...account,role:"OWNER"} as never,"8","all");
  expect(db.findFirst).toHaveBeenCalledTimes(1);
  expect(db.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{AND:[
    {propertyId:"property-1",audience:{in:["OWNER_OPERATIONAL","OWNER_FINANCIAL"]}},
    {sequence:{gt:8n}},
  ]}}));
 });
 it("returns ordered safe metadata without financial or prose fields",async()=>{db.findFirst.mockResolvedValueOnce({sequence:9n});db.findMany.mockResolvedValue([{id:"event-1",sequence:10n,entityType:"Payment",entityId:"payment-1",eventType:"SETTLEMENT_STATUS_CHANGED",recordVersion:0,committedAt:new Date("2026-11-06T10:00:00Z")}]);const result=await ownerEventPage({...account,role:"OWNER"} as never,"9",true);expect(result.events[0]).toEqual({id:"event-1",cursor:"10",entityType:"Payment",entityReference:"payment-1",eventType:"SETTLEMENT_STATUS_CHANGED",recordVersion:0,committedAt:"2026-11-06T10:00:00.000Z"});expect(JSON.stringify(result)).not.toMatch(/amount|guest|description|audit/i)});
});
