import {describe,it,expect} from "vitest";
import {canCollectOwnOrder,assertAssignedCashHandoverVerifier,assertOrderCollector,assertCashReceipt} from "./staff-cash-policy";
describe("staff cash responsibility",()=>{
 it("allows the ordering staff to use a registered payment terminal without a shift",()=>{expect(canCollectOwnOrder(["order.create"],"LNG-01")).toBe(true);expect(canCollectOwnOrder(["payment.lounge"],"LNG-01")).toBe(true)});
 it("rejects unknown terminals and unassigned permissions",()=>{expect(canCollectOwnOrder(["order.create"],"UNKNOWN")).toBe(false);expect(canCollectOwnOrder([],"LNG-01")).toBe(false)});
 it("rejects another employee collecting payment",()=>{expect(()=>assertOrderCollector("staff-1","staff-2")).toThrow("Only the staff member");expect(()=>assertOrderCollector("staff-1","staff-1")).not.toThrow()});
 it("requires explanations for expected or declared cash discrepancies",()=>{expect(()=>assertCashReceipt(10000,10000,9000)).toThrow();expect(()=>assertCashReceipt(10000,9000,10000)).toThrow();expect(()=>assertCashReceipt(10000,9000,10000,"Staff recounted the cash")).not.toThrow();expect(()=>assertCashReceipt(10000,10000,10000)).not.toThrow();expect(()=>assertCashReceipt(0,0,-1,"Invalid received cash")).toThrow()});
});
describe("cash handover assignment",()=>{
 it("requires an explicit matching assignment",()=>{expect(()=>assertAssignedCashHandoverVerifier("manager-1","staff-1",null)).toThrow("CASH_HANDOVER_NOT_ASSIGNED");expect(()=>assertAssignedCashHandoverVerifier("manager-1","staff-1","manager-2")).toThrow("CASH_HANDOVER_NOT_ASSIGNED");expect(()=>assertAssignedCashHandoverVerifier("manager-1","manager-1","manager-1")).toThrow("CASH_HANDOVER_SELF_VERIFICATION");expect(()=>assertAssignedCashHandoverVerifier("manager-1","staff-1","manager-1")).not.toThrow()});
});
