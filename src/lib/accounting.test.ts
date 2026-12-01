import {describe,expect,it} from "vitest";
import {calculateSaleTotals,isMoneyReceived,netOrderMinor,percentageChange,reconciliation} from "./accounting";
describe("accounting definitions",()=>{
 it("subtracts refunds",()=>expect(netOrderMinor({totalMinor:100000n,refunds:[{amountMinor:25000n}]})).toBe(75000n));
 it("does not invent a comparison",()=>expect(percentageChange(500,0)).toBeNull());
 it("flags discrepancies",()=>expect(reconciliation(100000,80000)).toEqual({expectedMinor:100000,verifiedMinor:80000,differenceMinor:-20000,status:"DISCREPANCY"}));
 it("calculates POS totals in integer minor units",()=>expect(calculateSaleTotals(100000,10000)).toEqual({subtotalMinor:100000,discountMinor:10000,serviceChargeMinor:4500,taxMinor:7088,totalMinor:101588}));
 it("rejects a discount larger than the sale",()=>expect(()=>calculateSaleTotals(10000,10001)).toThrow("INVALID_SALE_TOTALS"));
 it("does not classify credit or complimentary entries as money received",()=>{expect(isMoneyReceived("ROOM_CHARGE","SETTLED")).toBe(false);expect(isMoneyReceived("COMPLIMENTARY","RECORDED")).toBe(false)});
 it("requires verification for electronic receipts",()=>{expect(isMoneyReceived("BANK_TRANSFER","RECORDED")).toBe(false);expect(isMoneyReceived("BANK_TRANSFER","VERIFIED")).toBe(true);expect(isMoneyReceived("CASH","RECORDED")).toBe(true)});
});
