import { describe,it,expect } from "vitest";
import { canRecordService,drinkServiceStatus,matchesOrderFilter,orderViewStatus,orderDate,orderDateKey,posOrderVisibility,productionServiceLabel } from "./staff-order-view";
const base={status:"OPEN",stage:"NEW",served:false,cancelRequested:false,paymentStatus:"Unpaid"} as const;
describe("Orders register",()=>{
 it("shows drinks only as served or not served, including older preparing records",()=>{
  const drink={destination:"BAR",productionStage:"PREPARING"} as const;
  const order={...base,stage:"PREPARING" as const,items:[drink]};
  expect(orderViewStatus(order)).toBe("Not served");
  expect(matchesOrderFilter(order,"Preparing")).toBe(false);
  expect(orderViewStatus({...order,items:[{...drink,productionStage:"COLLECTED"}]})).toBe("Served");
 });
 it("uses the food stage independently of drinks on a mixed order",()=>{
  const drink={destination:"BAR",productionStage:"ACCEPTED"} as const;
  const order={...base,stage:"PREPARING" as const,items:[drink,{destination:"KITCHEN",productionStage:"COLLECTED" as const}]};
  expect(orderViewStatus(order)).toBe("Collected");
  expect(drinkServiceStatus(order,drink)).toBe("Not served");
 });
 it("keeps payment and operational status independent",()=>{const o={...base,status:"COMPLETED",paymentStatus:"Part Paid"} as const;expect(matchesOrderFilter(o,"Completed")).toBe(true);expect(matchesOrderFilter(o,"Part Paid")).toBe(true);expect(matchesOrderFilter(o,"Uncompleted")).toBe(false);expect(matchesOrderFilter(o,"Paid")).toBe(false)});
 it("excludes cancelled and voided orders from the staff register",()=>{
  for(const status of ["CANCELLED","VOIDED"] as const){
   const order={...base,status,cancelRequested:true,paymentStatus:"Paid" as const};
   expect(orderViewStatus(order)).toBe("Cancelled");
   expect(productionServiceLabel({...order,stage:"PREPARING"})).toBe("Cancelled");
   for(const filter of ["All Orders","Uncompleted","Cancellation Requested","Paid","Unpaid"] as const){
    expect(matchesOrderFilter(order,filter)).toBe(false);
   }
  }
  expect(orderViewStatus({...base,status:"COMPLETED",cancelRequested:true})).toBe("Completed");
 });
 it("distinguishes waiting, ready and collected production",()=>{expect(orderViewStatus({...base,status:"SENT_TO_KITCHEN"})).toBe("Pending");expect(orderViewStatus({...base,status:"SENT_TO_KITCHEN",stage:"PREPARING"})).toBe("Preparing");expect(orderViewStatus({...base,stage:"READY"})).toBe("Ready");expect(orderViewStatus({...base,stage:"COLLECTED"})).toBe("Collected");expect(orderViewStatus({...base,served:true})).toBe("Served")});
 it("enables service only after Kitchen collection",()=>{expect(productionServiceLabel({...base,stage:"READY"})).toContain("awaiting collection");expect(canRecordService({...base,stage:"READY"})).toBe(false);expect(canRecordService({...base,stage:"COLLECTED"})).toBe(true)});
 it("allows a fully paid order to be marked served after collection",()=>{expect(canRecordService({...base,status:"COMPLETED",stage:"COLLECTED"})).toBe(true);expect(canRecordService({...base,status:"COMPLETED",stage:"COLLECTED",served:true})).toBe(false)});
 it("uses Lagos calendar dates across UTC midnight",()=>{expect(orderDateKey("2026-10-25T23:30:00Z")).toBe("2026-10-26");expect(orderDate("2026-10-25T23:30:00Z")).toBe("26/10/2026")});
 it("scopes the POS register to its property and created or routed orders",()=>{expect(posOrderVisibility("hotel","RECEPTION",["order-1"])).toEqual({outlet:{propertyId:"hotel"},OR:[{id:{in:["order-1"]}},{intendedPaymentPoint:"RECEPTION"}]});expect(posOrderVisibility("hotel","LOUNGE",[]).OR).toEqual([{id:{in:[]}},{intendedPaymentPoint:{in:["INDOOR_BAR","LOUNGE"]}}])});
});
