import {beforeEach,describe,expect,it,vi} from "vitest";

const mocks=vi.hoisted(()=>({auth:vi.fn(),findUnique:vi.fn(),findFirst:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("../../auth",()=>({auth:mocks.auth,managementPortal:async()=>"owner"}));
vi.mock("@/lib/prisma",()=>({prisma:{user:{findUnique:mocks.findUnique,findFirst:mocks.findFirst}}}));
import {AuthorizationError,assertPropertyOwnership,isPosCentreAccount,requireActiveAccount,requireCashHandoverManager,requireManagerOperationalAccess,requireOwnerFinancialAccess} from "./authorization";

const row=(overrides:Record<string,unknown>={})=>({id:"user-1",role:"OWNER",propertyId:"property-1",active:true,permissions:[],staffId:null,name:"User",...overrides});

describe("central authorization policies",()=>{
 beforeEach(()=>{vi.clearAllMocks();mocks.auth.mockResolvedValue({user:{id:"user-1"}});mocks.findUnique.mockResolvedValue(row())});
 it("rejects unauthenticated requests before a database read",async()=>{mocks.auth.mockResolvedValue(null);await expect(requireActiveAccount()).rejects.toMatchObject({code:"UNAUTHENTICATED"});expect(mocks.findUnique).not.toHaveBeenCalled()});
 it("rejects inactive accounts",async()=>{mocks.findUnique.mockResolvedValue(row({active:false}));await expect(requireActiveAccount()).rejects.toMatchObject({code:"FORBIDDEN"})});
 it("rejects manager and POS-centre owner-financial access",async()=>{mocks.findUnique.mockResolvedValue(row({role:"MANAGER"}));await expect(requireOwnerFinancialAccess()).rejects.toBeInstanceOf(AuthorizationError);mocks.findUnique.mockResolvedValue(row({role:"STAFF",staffId:"RCP-01",permissions:["pos.login"]}));await expect(requireOwnerFinancialAccess()).rejects.toMatchObject({code:"FORBIDDEN"})});
 it("allows only a valid owner into financial services",async()=>{await expect(requireOwnerFinancialAccess()).resolves.toMatchObject({role:"OWNER",propertyId:"property-1"})});
 it("allows manager operational access without converting it to financial access",async()=>{mocks.findUnique.mockResolvedValue(row({role:"MANAGER"}));await expect(requireManagerOperationalAccess()).resolves.toMatchObject({role:"MANAGER"})});
 it("rejects cross-property resources",()=>{expect(()=>assertPropertyOwnership("property-2",row())).toThrow("FORBIDDEN");expect(()=>assertPropertyOwnership("property-1",row())).not.toThrow()});
 it("recognizes only configured shared POS centre accounts",()=>{expect(isPosCentreAccount({staffId:"RCP-01",permissions:["pos.login"]})).toBe(true);expect(isPosCentreAccount({staffId:"OTHER",permissions:["pos.login"]})).toBe(false)});
 it("requires an individual manager account while assignment supplies handover authority",async()=>{mocks.findUnique.mockResolvedValue(row({role:"STAFF",permissions:[]}));await expect(requireCashHandoverManager()).rejects.toMatchObject({code:"FORBIDDEN"});mocks.findUnique.mockResolvedValue(row({role:"MANAGER",staffId:"RCP-01",permissions:["pos.login"]}));await expect(requireCashHandoverManager()).rejects.toMatchObject({code:"FORBIDDEN"});mocks.findUnique.mockResolvedValue(row({role:"MANAGER",staffId:"MGR-1",permissions:[]}));await expect(requireCashHandoverManager()).resolves.toMatchObject({id:"user-1"})});
});
