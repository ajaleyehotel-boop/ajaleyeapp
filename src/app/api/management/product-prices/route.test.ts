import {beforeEach,describe,expect,it,vi} from "vitest";

const m=vi.hoisted(()=>({
  auth:vi.fn(),
  findMany:vi.fn(),
  bars:vi.fn(),
  stock:vi.fn(),
  findFirst:vi.fn(),
  update:vi.fn(),
  create:vi.fn(),
  updateMany:vi.fn(),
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
  outlet:{findMany:m.bars},inventoryItem:{findMany:m.stock},
  $transaction:m.transaction,
}}));

import {DELETE,GET,PATCH,POST,PUT} from "./route";

const jsonRequest=(method:"PATCH"|"DELETE"|"POST"|"PUT",body:unknown)=>new Request("http://localhost/api/management/product-prices",{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});

describe("management product catalogue",()=>{
  beforeEach(()=>{
    vi.clearAllMocks();
    m.auth.mockResolvedValue({id:"manager-1",propertyId:"property-1",role:"MANAGER"});
    m.findFirst.mockResolvedValue({id:"product-1",name:"Jollof rice — Beef"});
    m.update.mockResolvedValue({});
    m.audit.mockResolvedValue({});
    m.events.mockResolvedValue({count:4});
    m.transaction.mockImplementation(async callback=>callback({product:{update:m.update,create:m.create,updateMany:m.updateMany},auditLog:{create:m.audit},operationalEvent:{createMany:m.events}}));
  });

  it("reports zero stock separately from missing stock and reads all Bar Services inventory",async()=>{
    const drink={name:"Malt",category:"Drinks",productionClass:"DRINK",packageSize:24,costPriceMinor:0n,priceMinor:50000n};
    m.findMany.mockResolvedValue([{...drink,id:"empty",sku:"MALT"},{...drink,id:"new",sku:"NEW"}]);
    m.bars.mockResolvedValue([{id:"indoor",type:"BAR",code:"INDOOR"},{id:"shared",type:"BAR",code:"BAR"}]);
    m.stock.mockResolvedValue([{productId:"empty",quantity:0,reorderLevel:3}]);
    const response=await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({sharedBarConfigured:true,products:[
      {id:"empty",barStock:{quantity:0,reorderLevel:3}},
      {id:"new",barStock:null},
    ]});
    expect(m.stock).toHaveBeenCalledWith(expect.objectContaining({
      where:{outletId:{in:["indoor","shared"]},archivedAt:null,productId:{in:["empty","new"]}},
    }));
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
    expect(m.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({id:"product-1",propertyId:"property-1",active:true})}));
    expect(m.update).toHaveBeenCalledWith({where:{id:"product-1",propertyId:"property-1",active:true},data:{packageSize:1,costPriceMinor:200000,priceMinor:400000}});
    expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({action:"UPDATE_PRODUCT_PRICES",userId:"manager-1"})});
    expect(m.events).toHaveBeenCalledWith({data:expect.arrayContaining([
      expect.objectContaining({audience:"STAFF",eventType:"CATALOG_PRICE_UPDATED",targetEmployeeId:null,targetOutletId:null}),
      expect.objectContaining({audience:"MANAGER",eventType:"CATALOG_PRICE_UPDATED"}),
      expect.objectContaining({audience:"OWNER_OPERATIONAL",eventType:"CATALOG_PRICE_UPDATED"}),
      expect.objectContaining({audience:"OWNER_FINANCIAL",eventType:"CATALOG_PRICE_UPDATED"}),
    ])});
  });

  it("saves catalogue edits without overwriting the stored carton size or cost",async()=>{
    const response=await PATCH(jsonRequest("PATCH",{productId:"product-1",name:"Jollof Rice",sellingPriceMinor:400000}));
    expect(response.status).toBe(200);
    expect(m.update).toHaveBeenCalledWith({
      where:{id:"product-1",propertyId:"property-1",active:true},
      data:{name:"Jollof Rice",priceMinor:400000},
    });
  });

  it("creates a menu item with no purchasing cost or pack size",async()=>{
    m.create.mockResolvedValue({id:"food-1",sku:"MENU-FOOD",packageSize:1});
    const response=await POST(jsonRequest("POST",{name:"Amala",category:"Swallows",productionClass:"FOOD",sellingPriceMinor:300000}));
    expect(response.status).toBe(201);
    const fields=m.create.mock.calls[0][0].data;
    expect(fields).not.toHaveProperty("costPriceMinor");
    expect(fields).not.toHaveProperty("packageSize");
  });

  it("soft-removes active food and drink items and preserves historical rows",async()=>{
    const response=await DELETE(jsonRequest("DELETE",{productId:"product-1"}));
    expect(response.status).toBe(200);
    const where={id:"product-1",propertyId:"property-1",active:true,productionClass:{in:["FOOD","DRINK"]}};
    expect(m.findFirst).toHaveBeenCalledWith(expect.objectContaining({where}));
    expect(m.update).toHaveBeenCalledWith({where,data:{active:false}});
    expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({action:"DEACTIVATE_MENU_ITEM"})});
    expect(m.events).toHaveBeenCalledWith({data:expect.arrayContaining([expect.objectContaining({audience:"STAFF",eventType:"CATALOG_ITEM_REMOVED"})])});
  });

  it("adds a drink under an owner or manager's own property and a new category",async()=>{
    m.create.mockResolvedValue({id:"drink-1",sku:"MENU-DRINK"});
    const response=await POST(jsonRequest("POST",{name:"Zobo",category:"House Specials",productionClass:"DRINK",packageSize:1,costPriceMinor:0,sellingPriceMinor:120000,propertyId:"other-property"}));
    expect(response.status).toBe(201);
    expect(m.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({
      propertyId:"property-1",name:"Zobo",category:"House Specials",productionClass:"DRINK",priceMinor:120000,
    })}));
  });

  it("renames only the chosen category and type within the authenticated property",async()=>{
    m.updateMany.mockResolvedValue({count:2});
    const response=await PUT(jsonRequest("PUT",{category:"House Specials",newCategory:"Signature Drinks",productionClass:"DRINK"}));
    expect(response.status).toBe(200);
    expect(m.updateMany).toHaveBeenCalledWith({
      where:{propertyId:"property-1",active:true,category:"House Specials",productionClass:"DRINK"},
      data:{category:"Signature Drinks"},
    });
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
