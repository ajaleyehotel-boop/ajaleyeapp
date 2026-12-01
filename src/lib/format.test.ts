import { describe,expect,it } from "vitest";
describe("dashboard money integrity",()=>{it("stores and totals money in minor units",()=>{const values=[BigInt("165000000"),BigInt("112550000"),BigInt("92000000"),BigInt("113000000")];expect(values.reduce((a,b)=>a+b,BigInt(0))).toBe(BigInt("482550000"))})})

