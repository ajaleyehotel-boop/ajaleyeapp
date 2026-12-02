import {beforeEach,describe,expect,it,vi} from "vitest";

const m=vi.hoisted(()=>({
  auth:vi.fn(),
  findMany:vi.fn(),
  findFirst:vi.fn(),
  update:vi.fn(),
  audit:vi.fn(),
  events:vi.fn(),
  transaction:vi.fn(),
}));

vi.mock("server-only",()=>({}));
vi.mock("@/lib/authorization",()=>({
  requireManagerOperationalAccess:m.auth,
  authorizationStatus:(error:unknown)=>error instanceof Error&&error.message==="FORBIDDEN"?403:null,
}));
vi.mock("@/lib/prisma",()=>({prisma:{
  product:{findMany:m.findMany,findFirst:m.findFirst},
  $transaction:m.transaction,
}}));

import {DELETE,GET,PATCH} from "./route";

const jsonRequest=(method:"PATCH"|"DELETE",body:unknown)=>new Request("http://localhost/api/management/product-prices",{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});

describe("management product catalogue",()=>{
  beforeEach(()=>{
    vi.clearAllMocks();
    m.auth.mockResolvedValue({id:"manager-1",propertyId:"property-1",role:"MANAGER"});
    m.findFirst.mockResolvedValue({id:"product-1",name:"Jollof rice — Beef"});
    m.update.mockResolvedValue({});
    m.audit.mockResolvedValue({});
    m.events.mockResolvedValue({count:4});
    m.transaction.mockImplementation(async callback=>callback({product:{update:m.update},auditLog:{create:m.audit},operationalEvent:{createMany:m.events}}));
  });

  it("serializes protected prices without leaking a BigInt priceMinor field",async()=>{
    m.findMany.mockResolvedValue([{id:"product-1",name:"Jollof rice — Beef",sku:"MENU-1",category:"Rice dishes",productionClass:"FOOD",packageSize:1,costPriceMinor:150000n,priceMinor:350000n}]);
    const response=await GET();
    expect(response.status).toBe(200);
    const body=await response.json();
    expect(body.products[0]).toMatchObject({costPriceMinor:150000,sellingPriceMinor:350000,productionClass:"FOOD"});
    expect(body.products[0]).not.toHaveProperty("priceMinor");
  });

  it("updates a property-scoped price and broadcasts the fresh catalogue to staff",async()=>{
    const response=await PATCH(jsonRequest("PATCH",{productId:"product-1",packageSize:1,costPriceMinor:200000,sellingPriceMinor:400000}));
    expect(response.status).toBe(200);
    expect(m.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:"product-1",propertyId:"property-1",active:true}}));
    expect(m.update).toHaveBeenCalledWith({where:{id:"product-1"},data:{packageSize:1,costPriceMinor:200000,priceMinor:400000}});
    expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({action:"UPDATE_PRODUCT_PRICES",userId:"manager-1"})});
    expect(m.events).toHaveBeenCalledWith({data:expect.arrayContaining([
      expect.objectContaining({audience:"STAFF",eventType:"CATALOG_PRICE_UPDATED",targetEmployeeId:null,targetOutletId:null}),
      expect.objectContaining({audience:"MANAGER",eventType:"CATALOG_PRICE_UPDATED"}),
      expect.objectContaining({audience:"OWNER_OPERATIONAL",eventType:"CATALOG_PRICE_UPDATED"}),
      expect.objectContaining({audience:"OWNER_FINANCIAL",eventType:"CATALOG_PRICE_UPDATED"}),
    ])});
  });

  it("soft-removes only active food items and preserves historical rows",async()=>{
    const response=await DELETE(jsonRequest("DELETE",{productId:"product-1"}));
    expect(response.status).toBe(200);
    expect(m.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:"product-1",propertyId:"property-1",active:true,productionClass:"FOOD"}}));
    expect(m.update).toHaveBeenCalledWith({where:{id:"product-1"},data:{active:false}});
    expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({action:"DEACTIVATE_MENU_ITEM"})});
    expect(m.events).toHaveBeenCalledWith({data:expect.arrayContaining([expect.objectContaining({audience:"STAFF",eventType:"CATALOG_ITEM_REMOVED"})])});
  });

  it("does not update a product outside the authenticated property",async()=>{
    m.findFirst.mockResolvedValue(null);
    const response=await PATCH(jsonRequest("PATCH",{productId:"other-property-product",packageSize:1,costPriceMinor:0,sellingPriceMinor:350000}));
    expect(response.status).toBe(404);
    expect(m.transaction).not.toHaveBeenCalled();
  });

  it("rejects management access failures",async()=>{
    m.auth.mockRejectedValue(Error("FORBIDDEN"));
    expect((await GET()).status).toBe(403);
  });
});
