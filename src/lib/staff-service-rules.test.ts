import {describe,expect,it} from "vitest";
import {drawerMovementMinor,laundryNextStage,terminalRules,serviceDutyAllowed} from "./staff-service-rules";
describe("remaining staff service rules",()=>{
 it("keeps exactly three fixed payment points",()=>{expect(Object.keys(terminalRules)).toEqual(["RCP-01","IBR-01","LNG-01"]);expect(terminalRules["RCP-01"].duty).toBe("RECEPTION_POS")});
 it("does not use an unrelated daily assignment to authorize a different department",()=>{expect(serviceDutyAllowed("LAUNDRY","ORDER_TAKING")).toBe(false);expect(serviceDutyAllowed("LAUNDRY","LAUNDRY")).toBe(true);expect(serviceDutyAllowed("KITCHEN","KITCHEN")).toBe(true);expect(serviceDutyAllowed("KITCHEN","ORDER_TAKING")).toBe(false);expect(serviceDutyAllowed("HALL","RECEPTION_POS")).toBe(false);expect(serviceDutyAllowed("PAYMENT","KITCHEN")).toBe(false);expect(serviceDutyAllowed("RECEPTION","RECEPTION")).toBe(true)});
 it("routes laundry through the selected service, not an unrelated stage",()=>{expect(laundryNextStage("RECEIVED","IRONING")).toBe("IRONING");expect(laundryNextStage("WASHING","WASHING")).toBe("READY");expect(laundryNextStage("WASHING","WASH_AND_IRON")).toBe("IRONING");expect(laundryNextStage("DELIVERED")).toBeNull()});
 it("adds drawer cash coming in and subtracts cash going out",()=>{expect(drawerMovementMinor({fromLocation:"Safe",toLocation:"RCP-01",amountMinor:500000},"RCP-01")).toBe(500000);expect(drawerMovementMinor({fromLocation:"RCP-01",toLocation:"Bank",amountMinor:200000},"RCP-01")).toBe(-200000)});
 it("does not invent the direction of unidentified movements",()=>{expect(drawerMovementMinor({fromLocation:"Safe",toLocation:"Bank",amountMinor:200000},"RCP-01")).toBeNull()});
});
