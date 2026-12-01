import {beforeEach,describe,expect,it,vi} from "vitest";

const mocks=vi.hoisted(()=>({owner:vi.fn(),transaction:vi.fn()}));
vi.mock("@/lib/authorization",()=>({requireOwnerFinancialAccess:mocks.owner,authorizationStatus:(error:unknown)=>(error as {status?:number}).status??null}));
vi.mock("@/lib/prisma",()=>({prisma:{$transaction:mocks.transaction}}));
import {POST as receiveStock} from "./inventory/receipts/route";
import {POST as createPurchaseOrder} from "./purchasing/orders/route";
import {POST as createMovement} from "./money/movements/route";
import {PATCH as updatePayment} from "./money/payments/route";

const request=(body:Record<string,unknown>)=>new Request("http://localhost/api/test",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});

describe("owner financial write boundaries",()=>{
 beforeEach(()=>{vi.clearAllMocks();mocks.owner.mockRejectedValue({status:403})});
 it.each([
  ["inventory receipt",()=>receiveStock(request({}))],
  ["purchase order",()=>createPurchaseOrder(request({}))],
  ["cash movement",()=>createMovement(request({}))],
  ["payment settlement",()=>updatePayment(request({paymentId:"payment-1",action:"SETTLE"}))],
 ])("blocks a manager/POS request to %s before parsing or writing",async(_name,call)=>{const response=await call();expect(response.status).toBe(403);expect(mocks.transaction).not.toHaveBeenCalled()});
});
