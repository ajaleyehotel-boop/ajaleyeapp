import {createHash} from "node:crypto";
import {Prisma} from "@prisma/client";
import {ingredientSkuPrefix} from "@/lib/stock-units";
import {emitOperationalEvents,operationalAudience} from "@/lib/operational-events";

export function yieldThresholdReached(served:Prisma.Decimal,expected:Prisma.Decimal,percentage:number){
  const wholePortions=expected.floor();
  return wholePortions.gt(0)&&served.mul(100).gte(wholePortions.mul(percentage));
}

export function restockedYieldUpdate(
  stock: { quantity:Prisma.Decimal; portionsPerUnit:Prisma.Decimal|null } | null,
  added: Prisma.Decimal,
): Prisma.InventoryItemUpdateInput {
  if(!stock?.portionsPerUnit||!added.gt(0))return {};
  const portions=added.mul(stock.portionsPerUnit);
  return stock.quantity.isZero() ? {
    expectedPortions:portions,servedPortions:0,portionAlertSent:false,yieldRun:{increment:1},
  } : {expectedPortions:{increment:portions}};
}

export async function trackServedIngredients(
  tx:Prisma.TransactionClient, propertyId:string,
  orderItems:{productId:string;destination:string;quantity:Prisma.Decimal}[],
){
  const portions=new Map<string,Prisma.Decimal>();
  for(const item of orderItems){
    if(item.destination==="KITCHEN")portions.set(item.productId,(portions.get(item.productId)??new Prisma.Decimal(0)).plus(item.quantity));
  }
  if(!portions.size)return;
  const ingredients=await tx.inventoryItem.findMany({
    where:{
      outlet:{propertyId,type:"RESTAURANT"},product:{propertyId,active:true,sku:{startsWith:ingredientSkuPrefix}},
      portionProductIds:{hasSome:[...portions.keys()]},expectedPortions:{gt:0},quantity:{gt:0},
    },
    select:{id:true,outletId:true,portionProductIds:true,servedPortions:true,expectedPortions:true,
      alertPercentage:true,portionAlertSent:true,product:{select:{name:true}}},
    orderBy:{id:"asc"},
  });
  for(const ingredient of ingredients){
    const added=ingredient.portionProductIds.reduce((sum,id)=>sum.plus(portions.get(id)??0),new Prisma.Decimal(0));
    const served=ingredient.servedPortions.plus(added);
    const notify=ingredient.alertPercentage!==null&&!ingredient.portionAlertSent
      &&yieldThresholdReached(served,ingredient.expectedPortions,ingredient.alertPercentage);
    await tx.inventoryItem.update({
      where:{id:ingredient.id},
      data:{servedPortions:{increment:added},...(notify?{portionAlertSent:true}:{})},
    });
    if(notify)await notifyIngredientYield(tx,{
      propertyId,outletId:ingredient.outletId,id:ingredient.id,name:ingredient.product.name,
      served,expected:ingredient.expectedPortions,percentage:ingredient.alertPercentage!,
    });
  }
}

export async function notifyIngredientYield(tx:Prisma.TransactionClient, input:{
  propertyId:string;outletId:string;id:string;name:string;served:Prisma.Decimal;expected:Prisma.Decimal;percentage:number;
}){
  const {propertyId,outletId,id,name,served,expected,percentage}=input;
  await tx.notification.create({data:{
    propertyId,outletId,type:"LOW_STOCK",
    title:`${name} reached its portion alert`,
    body:`${served} of ${expected.floor()} expected portions served (${percentage}% alert).`,
    entityType:"IngredientYield",entityId:id,
  }});
  await emitOperationalEvents(tx,operationalAudience(propertyId,"InventoryItem",id,"INGREDIENT_YIELD_THRESHOLD",0));
}

export async function flagEarlyIngredientStockout(tx:Prisma.TransactionClient, input:{
  propertyId:string; outletId:string; inventoryId:string; productId:string; name:string; run:number;
  expected:Prisma.Decimal; served:Prisma.Decimal;
}){
  if(!input.expected.gt(input.served))return false;
  const reference=`ING-${createHash("sha256").update(`${input.inventoryId}:${input.run}`).digest("hex").slice(0,18).toUpperCase()}`;
  const previous=await tx.varianceCase.findUnique({where:{reference},select:{id:true}});
  if(previous)return true;
  const issue=await tx.varianceCase.create({data:{
    reference,propertyId:input.propertyId,outletId:input.outletId,productId:input.productId,
    salesQuantity:input.expected.toDecimalPlaces(3),kitchenQuantity:input.served.toDecimalPlaces(3),
    status:"PENDING_REVIEW",detectionRule:"INGREDIENT_EARLY_STOCKOUT",
    sourceType:"InventoryItem",sourceId:input.inventoryId,sourceVersion:input.run,
    evidence:{expectedPortions:input.expected.toString(),servedPortions:input.served.toString(),countedStock:0},
  },select:{id:true}});
  await tx.notification.create({data:{
    propertyId:input.propertyId,outletId:input.outletId,type:"OUT_OF_STOCK",
    title:`${input.name} ran out early`,
    body:`Counted zero stock after ${input.served} of ${input.expected} expected portions. Review ${reference}.`,
    entityType:"VarianceCase",entityId:issue.id,
  }});
  await emitOperationalEvents(tx,operationalAudience(input.propertyId,"VarianceCase",issue.id,"INGREDIENT_EARLY_STOCKOUT",input.run));
  return true;
}
