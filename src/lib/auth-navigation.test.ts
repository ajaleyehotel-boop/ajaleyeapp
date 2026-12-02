import {beforeEach,describe,expect,it,vi} from "vitest";
type Callback=(args:{token:Record<string,unknown>;user?:{id:string};account?:{provider:string}})=>Promise<Record<string,unknown>>;
const m=vi.hoisted(()=>({find:vi.fn(),jwt:undefined as Callback|undefined}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/prisma",()=>({prisma:{user:{findUnique:m.find}}}));
vi.mock("next-auth",()=>({default:(config:{callbacks:{jwt:Callback}})=>{m.jwt=config.callbacks.jwt;return{handlers:{},auth:vi.fn(),signIn:vi.fn(),signOut:vi.fn()}}}));
import "../../auth";
describe("navigation authentication identity resolution",()=>{
 beforeEach(()=>vi.clearAllMocks());
 it("does not re-resolve an already signed account ID on every navigation",async()=>{const result=await m.jwt!({token:{userId:"pos-1",email:"pos@example.invalid"}});expect(result.userId).toBe("pos-1");expect(m.find).not.toHaveBeenCalled()});
 it("uses the verified credentials account ID at sign-in",async()=>{const result=await m.jwt!({token:{email:"pos@example.invalid"},user:{id:"pos-1"},account:{provider:"credentials"}});expect(result.userId).toBe("pos-1");expect(m.find).not.toHaveBeenCalled()});
 it("replaces the previous identity when signing into another POS",async()=>{const result=await m.jwt!({token:{userId:"old-pos"},user:{id:"new-pos"},account:{provider:"credentials"}});expect(result.userId).toBe("new-pos")});
 it("still resolves an OAuth or legacy session without an internal account ID",async()=>{m.find.mockResolvedValue({id:"owner-1"});const result=await m.jwt!({token:{email:"owner@example.invalid"}});expect(result.userId).toBe("owner-1");expect(m.find).toHaveBeenCalledWith({where:{email:"owner@example.invalid"}})});
});
