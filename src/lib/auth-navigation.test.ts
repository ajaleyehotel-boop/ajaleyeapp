import {beforeEach,describe,expect,it,vi} from "vitest";
type Callback=(args:{token:Record<string,unknown>;user?:{id:string};account?:{provider:string}})=>Promise<Record<string,unknown>>;
const m=vi.hoisted(()=>({find:vi.fn(),jwt:undefined as Callback|undefined}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/prisma",()=>({prisma:{user:{findUnique:m.find}}}));
vi.mock("next-auth",()=>({default:(config:{callbacks:{jwt:Callback}})=>{m.jwt=config.callbacks.jwt;return{handlers:{},auth:vi.fn(),signIn:vi.fn(),signOut:vi.fn()}}}));
import "../../auth";
describe("navigation authentication identity resolution",()=>{
 beforeEach(()=>{vi.clearAllMocks();m.find.mockResolvedValue({id:"pos-1",active:true,passwordChangeRequired:false,passwordVersion:0})});
 it("revalidates the signed account by ID to enforce password resets",async()=>{const result=await m.jwt!({token:{userId:"pos-1",email:"pos@example.invalid"}});expect(result.userId).toBe("pos-1");expect(m.find).toHaveBeenCalledWith(expect.objectContaining({where:{id:"pos-1"}}))});
 it("uses the verified credentials account ID at sign-in",async()=>{const result=await m.jwt!({token:{email:"pos@example.invalid"},user:{id:"pos-1"},account:{provider:"credentials"}});expect(result.userId).toBe("pos-1");expect(m.find).toHaveBeenCalledWith(expect.objectContaining({where:{id:"pos-1"}}))});
 it("replaces the previous identity when signing into another POS",async()=>{const result=await m.jwt!({token:{userId:"old-pos"},user:{id:"new-pos"},account:{provider:"credentials"}});expect(result.userId).toBe("new-pos")});
 it("does not restore revoked or legacy sessions from email alone",async()=>{const result=await m.jwt!({token:{email:"owner@example.invalid"}});expect(result.userId).toBeUndefined();expect(m.find).not.toHaveBeenCalled()});
});
