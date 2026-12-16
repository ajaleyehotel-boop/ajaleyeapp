import { beforeEach,describe,expect,it,vi } from "vitest";
import { encode } from "next-auth/jwt";

const db=vi.hoisted(()=>({findUnique:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/prisma",()=>({prisma:{user:{findUnique:db.findUnique}}}));
vi.mock("@/lib/account-password-attempt",()=>({verifyAccountPasswordAttempt:vi.fn()}));
vi.mock("next-auth",async()=>{
 const {Auth}=await import("@auth/core");
 return {default:(config:Parameters<typeof Auth>[1])=>({
  handlers:{GET:(request:Request)=>Auth(request,{...config,basePath:"/api/auth",secret:process.env.AUTH_SECRET})},
 })};
});

import { portalSessionCookie,type Portal } from "../../../../../auth";
import { GET } from "./route";

const secret="test-only-ajaleye-session-secret-at-least-32-characters";
const kitchen={id:"kitchen-station",active:true,passwordChangeRequired:false,passwordVersion:2,role:"STAFF",staffId:"KIT-01",permissions:["kitchen.station"]};

async function cookie(portal:Portal,claims:Record<string,unknown>={}){
 const {name}=portalSessionCookie(portal);
 const token=await encode({secret,salt:name,maxAge:300,token:{userId:kitchen.id,passwordVersion:2,remember:true,...claims}});
 return `${name}=${token}`;
}
function renew(portal:Portal,cookies:string){
 return GET(new Request(`https://ajaleye.example/api/session/renew?portal=${portal}`,{headers:{cookie:cookies}}));
}

describe("portal session renewal",()=>{
 beforeEach(()=>{vi.resetAllMocks();vi.stubEnv("AUTH_SECRET",secret);db.findUnique.mockResolvedValue(kitchen)});

 it("renews only the Kitchen cookie when Kitchen and Staff are signed in",async()=>{
  const response=await renew("kitchen",`${await cookie("staff")}; ${await cookie("kitchen")}`);
  expect(response.status).toBe(204);
  const cookies=response.headers.getSetCookie();
  expect(cookies).toHaveLength(1);
  expect(cookies[0]).toContain(portalSessionCookie("kitchen").name+"=");
  expect(cookies[0]).not.toContain(portalSessionCookie("staff").name+"=");
 });

 it("does not treat a Staff session as a Kitchen session",async()=>{
  const response=await renew("kitchen",await cookie("staff"));
  expect(response.headers.getSetCookie()).toEqual([]);
  expect(db.findUnique).not.toHaveBeenCalled();
 });

 it("does not persist a browser-only session or renew a revoked station",async()=>{
  expect((await renew("kitchen",await cookie("kitchen",{remember:false}))).headers.getSetCookie()).toEqual([]);
  db.findUnique.mockResolvedValue({...kitchen,passwordVersion:3});
  expect((await renew("kitchen",await cookie("kitchen"))).headers.getSetCookie()).toEqual([]);
 });

 it("preserves the browser session during a temporary database failure",async()=>{
  db.findUnique.mockRejectedValue(Error("temporary database outage"));
  const response=await renew("kitchen",await cookie("kitchen"));
  expect(response.status).toBe(503);
  expect(response.headers.getSetCookie()).toEqual([]);
 });
});
