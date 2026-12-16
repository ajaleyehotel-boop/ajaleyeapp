import {Prisma} from "@prisma/client";
import {describe,expect,it,vi} from "vitest";
import {flagEarlyIngredientStockout,restockedYieldUpdate,trackServedIngredients,yieldThresholdReached} from "./ingredient-yields";
import {isCartonUnit,sharedInventoryStores} from "./stock-units";

vi.mock("server-only",()=>({}));
const decimal=(n:number)=>new Prisma.Decimal(n);

function transaction(){
  const db={
    inventoryItem:{findMany:vi.fn(),update:vi.fn()},
    varianceCase:{findUnique:vi.fn(),create:vi.fn().mockResolvedValue({id:"case"})},
    notification:{create:vi.fn()},operationalEvent:{createMany:vi.fn()},
  };
  return {db,tx:db as unknown as Prisma.TransactionClient};
}

describe("store inventory and ingredient yields",()=>{
  it("starts ten kilograms of semo at fifty expected portions and rounds alerts to actual servings",()=>{
    const restock=restockedYieldUpdate({quantity:decimal(0),portionsPerUnit:decimal(5)},decimal(10));
    expect(restock.expectedPortions).toEqual(decimal(50));
    expect(yieldThresholdReached(decimal(29),decimal(50),60)).toBe(false);
    expect(yieldThresholdReached(decimal(30),decimal(50),60)).toBe(true);
    expect(yieldThresholdReached(decimal(34),decimal(50),70)).toBe(false);
    expect(yieldThresholdReached(decimal(35),decimal(50),70)).toBe(true);
  });

  it("counts only linked Kitchen servings and sends one alert on crossing the threshold",async()=>{
    const {db,tx}=transaction();
    const semo={id:"semo",outletId:"kitchen",portionProductIds:["meal"],servedPortions:decimal(29),
      expectedPortions:decimal(50),alertPercentage:60,portionAlertSent:false,product:{name:"Semo"}};
    db.inventoryItem.findMany.mockResolvedValueOnce([semo]).mockResolvedValueOnce([{...semo,portionAlertSent:true,servedPortions:decimal(30)}]);
    const items=[
      {productId:"meal",destination:"KITCHEN",quantity:decimal(1)},
      {productId:"unlinked",destination:"KITCHEN",quantity:decimal(3)},
      {productId:"meal",destination:"INDOOR_BAR",quantity:decimal(1)},
    ];
    await trackServedIngredients(tx,"hotel",items);
    await trackServedIngredients(tx,"hotel",items);
    expect(db.inventoryItem.update).toHaveBeenNthCalledWith(1,{where:{id:"semo"},data:{
      servedPortions:{increment:decimal(1)},portionAlertSent:true,
    }});
    expect(db.notification.create).toHaveBeenCalledTimes(1);
    expect(db.notification.create).toHaveBeenCalledWith({data:expect.objectContaining({body:"30 of 50 expected portions served (60% alert)."})});
  });

  it("creates a review case only if a zero count comes before the expected yield",async()=>{
    const {db,tx}=transaction();
    const input={propertyId:"hotel",outletId:"kitchen",inventoryId:"semo",productId:"ingredient",name:"Semo",run:1,expected:decimal(50)};
    expect(await flagEarlyIngredientStockout(tx,{...input,served:decimal(50)})).toBe(false);
    expect(await flagEarlyIngredientStockout(tx,{...input,served:decimal(35)})).toBe(true);
    db.varianceCase.findUnique.mockResolvedValue({id:"case"});
    expect(await flagEarlyIngredientStockout(tx,{...input,served:decimal(35)})).toBe(true);
    expect(db.varianceCase.create).toHaveBeenCalledTimes(1);
    expect(db.varianceCase.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({
      detectionRule:"INGREDIENT_EARLY_STOCKOUT",status:"PENDING_REVIEW",
      evidence:{expectedPortions:"50",servedPortions:"35",countedStock:0},
    })}));
  });

  it("uses the main stock store for multiple bar locations and recognizes carton units",()=>{
    const outdoor={id:"outdoor",code:"OUTDOOR",type:"BAR"};
    const main={id:"main",code:"BAR",type:"BAR"};
    const kitchen={id:"kitchen",code:"RESTAURANT",type:"RESTAURANT"};
    expect(sharedInventoryStores([outdoor,main,kitchen])).toEqual([main,kitchen]);
    expect(isCartonUnit("Cartons")).toBe(true);
    expect(isCartonUnit("kg")).toBe(false);
  });
});
