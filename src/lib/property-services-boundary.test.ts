import {describe,expect,it} from "vitest";
import {readFileSync} from "node:fs";
const read=(path:string)=>readFileSync(path,"utf8");
describe("property service boundaries",()=>{
 it("forces staff hall creation to remain an enquiry",()=>{const route=read("src/app/api/staff/services/route.ts");expect(route).toContain('status:"ENQUIRY"');expect(route).not.toMatch(/hallBooking\.create\([\s\S]{0,500}status:d\.status/)});
 it("requires delegated manager authority and Reception clearance for confirmation",()=>{const route=read("src/app/api/manager/property-services/route.ts");expect(route).toContain('hall.booking.manage');expect(route).toContain("hallCleared");expect(route).not.toContain("payment.create")});
 it("keeps manager laundry projection free of price and amount fields",()=>{const loader=read("src/lib/manager-laundry.ts");expect(loader).not.toMatch(/amountMinor|unitPriceMinor|totalMinor|bookingMinor/)});
 it("preserves separate reservation, room and service-readiness state",()=>{const route=read("src/app/api/staff/reception/route.ts"),tasks=read("src/app/api/staff/tasks/route.ts");expect(route).toContain("reservation.updateMany");expect(route).toContain("room.updateMany");expect(tasks).toContain("roomServiceState.upsert");expect(tasks).not.toContain("reservation.update")});
});
