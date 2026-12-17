import {Prisma} from "@prisma/client";
import {beforeEach,describe,expect,it,vi} from "vitest";

const mocks=vi.hoisted(()=>({
  outlets:vi.fn(),outlet:vi.fn(),findStock:vi.fn(),updateStock:vi.fn(),freezeUnits:vi.fn(),audit:vi.fn(),product:vi.fn(),current:vi.fn(),upsert:vi.fn(),prior:vi.fn(),movement:vi.fn(),flag:vi.fn(),access:vi.fn(),
}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/authorization",()=>({
  requireManagerOperationalAccess:mocks.access,authorizationStatus:()=>null,
}));
vi.mock("@/lib/ingredient-yields",async importOriginal=>({
  ...await importOriginal<typeof import("@/lib/ingredient-yields")>(),flagEarlyIngredientStockout:mocks.flag,
}));
vi.mock("@/lib/prisma",()=>({prisma:{$transaction:(work:(tx:unknown)=>unknown)=>work({
  outlet:{findMany:mocks.outlets,findFirst:mocks.outlet},product:{findFirst:mocks.product},
  inventoryItem:{findUnique:mocks.current,upsert:mocks.upsert,findFirst:mocks.findStock,update:mocks.updateStock},
  stockMovement:{findUnique:mocks.prior,create:mocks.movement,updateMany:mocks.freezeUnits},auditLog:{create:mocks.audit},
})}}));
import {POST,PUT} from "./route";

const decimal=(value:number)=>new Prisma.Decimal(value);
const request=(body:Record<string,unknown>)=>new Request("https://hotel.example/api/management/stock-entry",{
  method:"POST",body:JSON.stringify({
    requestId:"bcb4a156-23ce-4a55-8ddb-03189c415dc0",productId:"product",reason:"Physical register",...body,
  }),
});

describe("manual inventory entries",()=>{
  beforeEach(()=>{
    vi.resetAllMocks();
    mocks.access.mockResolvedValue({id:"manager",propertyId:"hotel",role:"MANAGER"});
    mocks.outlets.mockResolvedValue([
      {id:"kitchen",type:"RESTAURANT",code:"RESTAURANT"},
      {id:"bar",type:"BAR",code:"BAR"},
      {id:"outdoor",type:"BAR",code:"OUTDOOR"},
    ]);
    mocks.upsert.mockResolvedValue({id:"stock"});
    mocks.movement.mockResolvedValue({reference:"STK-1"});
  });

  it("records a defect in the stock unit and deducts it with before and after counts",async()=>{
    mocks.product.mockResolvedValue({sku:"DRINK-1",name:"Malt",productionClass:"DRINK",packageSize:24});
    mocks.current.mockResolvedValue({quantity:decimal(20),unit:"bottle/can",archivedAt:null});
    const body={outletId:"bar",direction:"DEFECT",quantity:3,expectedUnit:"bottle/can",reason:"Bottles damaged"};
    expect((await POST(request(body))).status).toBe(201);
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({update:expect.objectContaining({quantity:decimal(17)})}));
    expect(mocks.movement).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({
      type:"ADJUSTMENT_OUT",quantity:decimal(-3),staffId:"manager",recordedUnit:"bottle/can",
    })}));
    expect(mocks.audit).toHaveBeenCalledWith({data:expect.objectContaining({
      action:"STOCK_DEFECT",before:{quantity:"20"},after:expect.objectContaining({quantity:"17",deducted:"3",reason:"Bottles damaged"}),
    })});
    mocks.prior.mockResolvedValue({reference:"STK-1"});
    expect((await POST(request(body))).status).toBe(201);
    expect(mocks.movement).toHaveBeenCalledTimes(1);
  });

  it("blocks defect entries by an owner and managers cannot make stock negative",async()=>{
    const body={outletId:"bar",direction:"DEFECT",quantity:3,expectedUnit:"bottle/can"};
    mocks.access.mockResolvedValueOnce({id:"owner",propertyId:"hotel",role:"OWNER"});
    expect((await POST(request(body))).status).toBe(403);
    mocks.product.mockResolvedValue({sku:"DRINK-1",name:"Malt",productionClass:"DRINK",packageSize:24});
    mocks.current.mockResolvedValue({quantity:decimal(2),unit:"bottle/can",archivedAt:null});
    expect((await POST(request(body))).status).toBe(409);
    expect(mocks.movement).not.toHaveBeenCalled();
  });

  it("converts the balance and yield to a custom unit while preserving historical labels",async()=>{
    mocks.outlet.mockResolvedValue({id:"kitchen"});
    mocks.findStock.mockResolvedValue({id:"rice",unit:"kg",quantity:decimal(10),reorderLevel:decimal(2),
      portionsPerUnit:decimal(5),product:{name:"Rice"}});
    const response=await PUT(request({action:"EDIT_UNIT",outletId:"kitchen",expectedUnit:"kg",unit:"500 g bag",factor:"2"}));
    expect(response.status).toBe(200);
    expect(mocks.freezeUnits).toHaveBeenCalledWith({where:{inventoryItemId:"rice",recordedUnit:null},data:{recordedUnit:"kg"}});
    expect(mocks.updateStock).toHaveBeenCalledWith(expect.objectContaining({
      data:expect.objectContaining({unit:"500 g bag",quantity:decimal(20),reorderLevel:decimal(4),portionsPerUnit:decimal(2.5)}),
    }));
    expect(mocks.movement).toHaveBeenCalledWith(expect.objectContaining({
      data:expect.objectContaining({type:"COUNT",countedQuantity:decimal(20),recordedUnit:"500 g bag"}),
    }));
  });

  it("records a zero count as a balance replacement and flags an early kitchen stockout",async()=>{
    mocks.product.mockResolvedValue({sku:"INGREDIENT-SEMO",name:"Semo",productionClass:null});
    mocks.current.mockResolvedValue({quantity:decimal(10),portionsPerUnit:decimal(5),expectedPortions:decimal(50),servedPortions:decimal(30),yieldRun:1});
    mocks.flag.mockResolvedValue(true);
    const result=await POST(request({outletId:"kitchen",direction:"COUNT",quantity:0}));
    expect(await result.json()).toMatchObject({discrepancy:true});
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({update:expect.objectContaining({quantity:decimal(0)})}));
    expect(mocks.movement).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({
      type:"COUNT",quantity:decimal(-10),countedQuantity:decimal(0),
    })}));
    expect(mocks.flag).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({expected:decimal(50),served:decimal(30)}));
  });

  it("records a drink purchase in cartons but holds bottles or cans in the shared bar",async()=>{
    mocks.product.mockResolvedValue({sku:"DRINK",name:"Drink",productionClass:"DRINK",packageSize:12});
    const result=await POST(request({outletId:"bar",direction:"PURCHASE",quantity:3,purchaseCostMinor:3000000}));
    expect(result.status).toBe(201);
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({create:expect.objectContaining({
      outletId:"bar",quantity:decimal(36),unit:"bottle/can",
    })}));
    expect(mocks.movement).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({
      quantity:decimal(36),purchaseCostMinor:3000000,reason:expect.stringContaining("3 carton(s) × 12"),
    })}));
    expect((await POST(request({outletId:"outdoor",direction:"PURCHASE",quantity:3,purchaseCostMinor:3000000}))).status).toBe(409);
  });
});
