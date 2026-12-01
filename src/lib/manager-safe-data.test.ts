import {describe,expect,it} from "vitest";
import {vi} from "vitest";
vi.mock("server-only",()=>({}));
import {maskContact,safeOperationalMetadata,safeOperationalSummary} from "./manager-safe-data";

describe("manager-safe projections",()=>{
 it("never projects legacy financial or contact text",()=>{const projected=safeOperationalSummary({action:"REQUEST_OUTSTANDING_BALANCE",entityType:"Order",entityId:"order-1",module:"Guest"});expect(projected).toBe("Request Outstanding Balance · Order order-1");expect(projected).not.toContain("75000");expect(projected).not.toContain("08012345678")});
 it("allowlists metadata and excludes nested sensitive fields",()=>{expect(safeOperationalMetadata({status:"READY",quantity:2,amountMinor:"5000",guest:{phone:"08012345678"},password:"secret"})).toEqual({status:"READY",quantity:2})});
 it("returns only a masked contact",()=>{const masked=maskContact("0801 234 5678");expect(masked).not.toBe("0801 234 5678");expect(masked).not.toContain("2345678")});
});
