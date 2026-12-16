import { beforeEach, describe, expect, it, vi } from "vitest";
import { businessRangeBounds } from "./date-range";
import { recordedSale } from "./recorded-sales";

const mocks=vi.hoisted(()=>({orders:vi.fn(),expenses:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/authorization",()=>({requireOwnerFinancialAccess:async()=>({propertyId:"hotel"})}));
vi.mock("@/lib/prisma",()=>{
  const empty=async()=>[];
  return {prisma:{
    dailyExpense:{aggregate:mocks.expenses},order:{findMany:mocks.orders,groupBy:empty},outlet:{findMany:empty},reservation:{findMany:empty},
    payment:{groupBy:empty},inventoryItem:{findMany:empty},reconciliation:{findMany:empty},notification:{count:async()=>0},
  }};
});
import {getSalesData} from "./sales";
import {getDashboardData} from "./dashboard";

const meal={productId:"food",destination:"KITCHEN",quantity:1,totalMinor:450000n,
  product:{productionClass:"FOOD" as const,name:"Amala",category:"Meals"}};
const drink={productId:"drink",destination:"INDOOR_BAR",quantity:1,totalMinor:150000n,
  product:{productionClass:"DRINK" as const,name:"Zobo",category:"Drinks"}};
const sale={
  id:"order",reference:"ORD-1",totalMinor:600000n,subtotalMinor:600000n,discountMinor:0n,serviceChargeMinor:0n,taxMinor:0n,
  outlet:{type:"LOUNGE" as const},staff:{name:"Server"},status:"READY",
  items:[meal,drink],refunds:[{id:"refund",amountMinor:10001n,createdAt:new Date("2026-12-05T09:00:00+01:00")}],
  payments:[{id:"payment",amountMinor:600000n,method:"CASH",status:"RECORDED",createdAt:new Date("2026-12-05T12:00:00+01:00")}],
};

describe("owner sales reporting",()=>{
  beforeEach(()=>{
    mocks.orders.mockReset();
    mocks.expenses.mockReset().mockResolvedValue({_sum:{amountMinor:null}});
  });

  it("uses Lagos midnight and January 1 for day and year-to-date sales",()=>{
    const now=new Date("2026-12-05T23:15:00Z");
    expect(businessRangeBounds("today",undefined,undefined,now).start.toISOString()).toBe("2026-12-05T23:00:00.000Z");
    expect(businessRangeBounds("week",undefined,undefined,now).start.toISOString()).toBe("2026-11-29T23:00:00.000Z");
    expect(businessRangeBounds("month",undefined,undefined,now).start.toISOString()).toBe("2026-11-30T23:00:00.000Z");
    const year=businessRangeBounds("year",undefined,undefined,now);
    expect(year.start.toISOString()).toBe("2025-12-31T23:00:00.000Z");
    expect(year.end.toISOString()).toBe("2026-12-06T23:00:00.000Z");
  });

  it("keeps food in Restaurant and drinks in Bar Services, preserving all kobo after a refund",()=>{
    const {net}=recordedSale(sale);
    expect(net.get("RESTAURANT")).toBe(442499n);
    expect(net.get("BAR")).toBe(147500n);
    expect([...net.values()].reduce((sum,amount)=>sum+amount,0n)).toBe(589999n);
    expect(recordedSale({...sale,outlet:{type:"HOTEL"},items:[]}).net.get("HOTEL")).toBe(589999n);
  });

  it("filters by the attributed items, includes every sale in totals, and compares the same outlet",async()=>{
    const orders=Array.from({length:205},(_,index)=>({...sale,id:`order-${index}`}));
    mocks.orders.mockResolvedValueOnce(orders).mockResolvedValueOnce([sale]);
    mocks.expenses.mockResolvedValueOnce({_sum:{amountMinor:12550n}});
    const result=await getSalesData("year","RESTAURANT");
    const {start,end}=businessRangeBounds("year");
    expect(mocks.expenses).toHaveBeenCalledWith({
      where:{propertyId:"hotel",outlet:"RESTAURANT",recordedAt:{gte:start,lt:end}},
      _sum:{amountMinor:true},
    });
    expect(result).toMatchObject({
      totalSalesMinor:442499*205,netSalesMinor:442499*205,refundsMinor:7501*205,expensesMinor:12550,
      outlets:{RESTAURANT:{completed:205},LOUNGE:{completed:0}},payments:{CASH:450000*205},
      topItems:[{name:"Amala",quantity:205}],chart:[{label:"Dec",RESTAURANT:442499*205}],
    });
    expect(result.transactions).toHaveLength(10);
    expect(result.transactions[0]).toMatchObject({outlet:"Restaurant",items:"Amala",amountMinor:450000});
    expect(mocks.orders.mock.calls[0][0]).not.toHaveProperty("take");
    expect(mocks.orders.mock.calls[0][0].where.outlet).toEqual({propertyId:"hotel"});
  });

  it("reports Car Wash receipts separately from hotel lodging", async () => {
    const wash = {
      ...sale, reference:"CW-1", serviceType:"LODGING", carWash:{orderId:"wash"}, reservationId:null,
      outlet:{type:"HOTEL" as const}, items:[], refunds:[],
      payments:[{...sale.payments[0],amountMinor:200000n}],
    };
    mocks.orders.mockResolvedValueOnce([wash]).mockResolvedValueOnce([]);
    const result = await getSalesData("month","CAR_WASH");
    expect(result).toMatchObject({
      totalSalesMinor:200000, outlets:{CAR_WASH:{salesMinor:200000},HOTEL:{salesMinor:0}},
      transactions:[{outlet:"Car Wash",amountMinor:200000}],
    });
  });

  it("uses the same outlet split on the main dashboard",async()=>{
    mocks.orders.mockResolvedValueOnce([{
      ...sale, outlet:{...sale.outlet,name:"Lounge"}, guest:null,
    }]).mockResolvedValueOnce([]);
    const result=await getDashboardData("month");
    expect(result).toMatchObject({
      connected:true,totalSalesMinor:589999,completedTransactions:1,
      outlets:{RESTAURANT:{salesMinor:442499,completed:1},BAR:{salesMinor:147500,completed:1}},
      chart:[{label:"05/12/2026",RESTAURANT:442499,BAR:147500}],
      recentTransactions:[{reference:"ORD-1",amountMinor:600000,outlet:expect.stringContaining("Restaurant")},{reference:"ORD-1",amountMinor:-10001}],
    });
  });

  it("shows the ₦6,500 Lounge food receipt under Restaurant before the order is closed",async()=>{
    mocks.orders.mockResolvedValueOnce([{
      ...sale,items:[{...meal,totalMinor:650000n}],refunds:[],payments:[{...sale.payments[0],amountMinor:650000n}],
    }]).mockResolvedValueOnce([]);
    const result=await getSalesData("month");
    expect(result).toMatchObject({
      totalSalesMinor:650000,netSalesMinor:650000,outlets:{RESTAURANT:{salesMinor:650000},LOUNGE:{salesMinor:0}},
      payments:{CASH:650000},transactions:[{outlet:"Restaurant",amountMinor:650000}],
    });
    expect(mocks.orders.mock.calls[0][0].where).toMatchObject({
      status:{not:"DRAFT"},
      OR:expect.arrayContaining([{payments:{some:expect.objectContaining({createdAt:expect.any(Object)})}}]),
    });
  });
});
