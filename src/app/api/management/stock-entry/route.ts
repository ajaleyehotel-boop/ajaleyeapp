import { barServiceOutletOptions, isBarService } from "@/lib/service-location-label";
import {randomUUID} from "node:crypto";
import {Prisma} from "@prisma/client";
import {z} from "zod";
import {authorizationStatus,requireManagerOperationalAccess} from "@/lib/authorization";
import {flagEarlyIngredientStockout,notifyIngredientYield,restockedYieldUpdate,yieldThresholdReached} from "@/lib/ingredient-yields";
import {ingredientSkuPrefix,isCartonUnit,sharedInventoryStores} from "@/lib/stock-units";
import {prisma} from "@/lib/prisma";

const decimalQuantity=z.number().min(0).max(100000).refine(n=>new Prisma.Decimal(n).decimalPlaces()<=3);
const schema=z.object({
  requestId:z.uuid(),outletId:z.string().min(1),productId:z.string().min(1),
  quantity:decimalQuantity,direction:z.enum(["IN","OUT","PURCHASE","COUNT","DEFECT"]),expectedUnit:z.string().min(1).max(80).optional(),
  reason:z.string().trim().min(2).max(160),
  purchaseCostMinor:z.number().int().nonnegative().max(10_000_000_000).optional(),
}).refine(entry=>entry.direction==="COUNT"||entry.quantity>0)
  .refine(entry=>entry.direction!=="PURCHASE"||entry.purchaseCostMinor!==undefined)
  .refine(entry=>entry.direction!=="DEFECT"||Boolean(entry.expectedUnit));
const ingredientUnit=z.string().trim().min(1).max(30)
  .refine(value=>!isCartonUnit(value)&&!/[\r\n\t]/.test(value));
const settingsSchema=z.discriminatedUnion("action",[
  z.object({action:z.literal("REGISTER_STORE_ITEM"),outletId:z.string().min(1),productId:z.string().min(1)}),
  z.object({action:z.literal("ADD_INGREDIENT"),outletId:z.string().min(1),name:z.string().trim().min(2).max(120),unit:ingredientUnit}),
  z.object({
    action:z.literal("EDIT_UNIT"),outletId:z.string().min(1),productId:z.string().min(1),
    unit:ingredientUnit,expectedUnit:z.string().min(1),
    factor:z.string().trim().regex(/^\d{1,9}(?:\.\d{1,6})?$/).refine(value=>Number(value)>0),
  }),
  z.object({
    action:z.literal("SET_YIELD"),outletId:z.string().min(1),productId:z.string().min(1),
    baseQuantity:decimalQuantity.refine(n=>n>0),portions:z.number().int().positive().max(100000),
    alertPercentage:z.number().int().min(1).max(100),
    portionProductIds:z.array(z.string().min(1)).min(1).max(500),
  }),
]);
const headers={"Cache-Control":"private, no-store"};
const respond=(body:object,status=200)=>Response.json(body,{headers,status});
const outletSelect={id:true,name:true,type:true,code:true} as const;

export async function GET(){
  try{
    const {propertyId}=await requireManagerOperationalAccess();
    const outlets=barServiceOutletOptions(await prisma.outlet.findMany({where:{propertyId},select:outletSelect,orderBy:{id:"asc"}}));
    const storeIds=outlets.map(outlet=>outlet.id);
    const [products,stock,movements,discrepancies,defects]=await Promise.all([
      prisma.product.findMany({
        where:{propertyId,active:true},select:{id:true,name:true,sku:true,category:true,productionClass:true,packageSize:true},
        orderBy:{name:"asc"},
      }),
      prisma.inventoryItem.findMany({
        where:{archivedAt:null,outletId:{in:storeIds},product:{propertyId}},
        select:{id:true,outletId:true,productId:true,product:{select:{name:true}},quantity:true,unit:true,portionsPerUnit:true,alertPercentage:true,portionProductIds:true,
          expectedPortions:true,servedPortions:true,portionAlertSent:true},
      }),
      prisma.stockMovement.findMany({
        where:{outletId:{in:storeIds},OR:[{purchaseCostMinor:{not:null}},{countedQuantity:{not:null}}]},
        select:{id:true,idempotencyKey:true,reference:true,outletId:true,quantity:true,purchaseCostMinor:true,countedQuantity:true,recordedUnit:true,createdAt:true,reason:true,staff:{select:{name:true}},
          inventoryItem:{select:{unit:true,product:{select:{name:true}}}}},
        orderBy:{createdAt:"desc"},take:40,
      }),
      prisma.varianceCase.findMany({
        where:{propertyId,detectionRule:"INGREDIENT_EARLY_STOCKOUT"},
        select:{id:true,outletId:true,reference:true,status:true,salesQuantity:true,kitchenQuantity:true,product:{select:{name:true}}},
        orderBy:{createdAt:"desc"},take:40,
      }),
      prisma.auditLog.findMany({
        where:{propertyId,module:"Inventory",action:"STOCK_DEFECT",entityType:"InventoryItem",status:"Success"},
        select:{id:true,createdAt:true,before:true,after:true,user:{select:{name:true}}},
        orderBy:[{createdAt:"desc"},{id:"desc"}],take:100,
      }),
    ]);
    return respond({
      outlets,products,
      defects:defects.map(event=>({
        id:event.id,createdAt:event.createdAt,manager:event.user?.name??"Manager",
        before:(event.before as {quantity:string}|null)?.quantity,
        ...(event.after as {quantity:string;deducted:string;unit:string;reference:string;reason:string;product:string;store:string}|null),
      })),
      stock:stock.map(item=>({...item,quantity:Number(item.quantity),
        portionsPerUnit:item.portionsPerUnit?.toNumber()??null,expectedPortions:Number(item.expectedPortions.floor()),servedPortions:Number(item.servedPortions)})),
      movements:movements.map(({idempotencyKey,recordedUnit,...item})=>({...item,inventoryItem:{...item.inventoryItem,unit:recordedUnit??item.inventoryItem.unit},editable:item.purchaseCostMinor!==null&&idempotencyKey.startsWith(`stock-entry:${propertyId}:`),quantity:Number(item.quantity),countedQuantity:item.countedQuantity?.toNumber()??null,
        purchaseCostMinor:item.purchaseCostMinor===null?null:Number(item.purchaseCostMinor)})),
      discrepancies:discrepancies.map(item=>({...item,salesQuantity:Number(item.salesQuantity),kitchenQuantity:Number(item.kitchenQuantity)})),
    });
  }catch(error){
    return respond({error:"Stock records are unavailable."},authorizationStatus(error)??503);
  }
}

export async function POST(request:Request){
  try{
    const account=await requireManagerOperationalAccess();
    const parsed=schema.safeParse(await request.json().catch(()=>null));
    if(!parsed.success)return respond({error:"Check the store, quantity, reason and purchase cost."},400);
    const {outletId,productId,requestId,quantity,direction,reason,purchaseCostMinor,expectedUnit}=parsed.data;
    const defect=direction==="DEFECT";
    if(defect&&account.role!=="MANAGER")return respond({error:"Only a manager can record defective stock."},403);
    const result=await prisma.$transaction(async tx=>{
      const outlets=sharedInventoryStores(await tx.outlet.findMany({where:{propertyId:account.propertyId},select:outletSelect,orderBy:{id:"asc"}}));
      const outlet=outlets.find(item=>item.id===outletId);
      const product=await tx.product.findFirst({
        where:{id:productId,propertyId:account.propertyId,active:true},
        select:{sku:true,name:true,productionClass:true,packageSize:true},
      });
      if(!outlet||!product)return null;
      const ingredient=product.sku.startsWith(ingredientSkuPrefix);
      const sharedBar=isBarService(outlet.type);
      if((ingredient&&outlet.type!=="RESTAURANT")||(product.sku.startsWith("LODGING-")&&outlet.type!=="HOTEL"))return null;
      if((sharedBar&&product.productionClass!=="DRINK")||(!ingredient&&!Number.isInteger(quantity)))return null;
      const key=`${defect?"stock-entry-defect":"stock-entry"}:${account.propertyId}:${requestId}`;
      const prior=await tx.stockMovement.findUnique({where:{idempotencyKey:key},select:{reference:true}});
      if(prior)return prior;
      const where={outletId_productId:{outletId,productId}};
      const current=await tx.inventoryItem.findUnique({where});
      if(ingredient&&(!current||current.archivedAt))return null;
      if(defect&&(!current||current.archivedAt||current.unit!==expectedUnit))return null;
      const oldQuantity=current?.quantity??new Prisma.Decimal(0);
      const amount=new Prisma.Decimal(quantity).mul(direction==="PURCHASE"&&sharedBar?product.packageSize:1);
      const delta=direction==="COUNT"?amount.minus(oldQuantity):(direction==="OUT"||defect)?amount.negated():amount;
      const newQuantity=oldQuantity.plus(delta);
      if(newQuantity.lt(0))return null;
      const yieldUpdate=defect&&current?.portionsPerUnit ? {
        expectedPortions:Prisma.Decimal.max(current.servedPortions,current.expectedPortions.minus(amount.mul(current.portionsPerUnit))),
      } : direction!=="COUNT"||oldQuantity.isZero()?restockedYieldUpdate(current,delta):{};
      const stock=await tx.inventoryItem.upsert({
        where,
        create:{outletId,productId,quantity:newQuantity,unit:sharedBar?"bottle/can":"unit"},
        update:{quantity:newQuantity,archivedAt:null,version:{increment:1},...yieldUpdate,...(sharedBar&&!defect?{unit:"bottle/can"}:{})},
        select:{id:true},
      });
      const movement=await tx.stockMovement.create({
        data:{
          reference:`STK-${randomUUID()}`,idempotencyKey:key,inventoryItemId:stock.id,outletId,staffId:account.id,
          type:direction==="COUNT"?"COUNT":direction==="PURCHASE"?"RECEIPT":direction==="IN"?"ADJUSTMENT_IN":"ADJUSTMENT_OUT",
          quantity:delta,reason:direction==="PURCHASE"&&sharedBar?`${reason} · ${quantity} carton(s) × ${product.packageSize}`:reason,
          ...(direction==="PURCHASE"?{purchaseCostMinor}:{}),
          ...(direction==="COUNT"?{countedQuantity:amount}:{}),
          ...(defect?{recordedUnit:current!.unit}:{}),
        },
        select:{reference:true},
      });
      const discrepancy=direction==="COUNT"&&amount.isZero()&&ingredient&&current?.portionsPerUnit
        ? await flagEarlyIngredientStockout(tx,{
          propertyId:account.propertyId,outletId,inventoryId:stock.id,productId,name:product.name,
          run:current.yieldRun,expected:current.expectedPortions.floor(),served:current.servedPortions,
        }) : false;
      await tx.auditLog.create({data:{
        propertyId:account.propertyId,userId:account.id,module:"Inventory",action:`STOCK_${direction}`,
        status:"Success",entityType:"InventoryItem",entityId:stock.id,
        description:`${direction==="PURCHASE"?"Recorded a purchase":direction==="COUNT"?"Recorded a stock count":defect?"Recorded defective stock":"Adjusted stock"} for ${product.name}`,
        before:{quantity:oldQuantity.toString()},
        after:{quantity:newQuantity.toString(),reference:movement.reference,...(direction==="PURCHASE"?{purchaseCostMinor}:{}),
          ...(defect?{deducted:amount.toString(),unit:current!.unit,reason,product:product.name,
            store:outlet.type==="BAR"?"Bar Services":outlet.type==="HOTEL"?"Lodging store":outlet.type==="RESTAURANT"?"Kitchen store":outlet.name}:{})},
      }});
      return {...movement,discrepancy};
    },{isolationLevel:"Serializable"});
    return result ? respond(result,201) : respond({error:"Check the store, product, units and available stock."},409);
  }catch(error){
    return respond({error:"Could not confirm the stock entry. Retry the same entry."},authorizationStatus(error)??503);
  }
}

export async function PUT(request:Request){
  try{
    const account=await requireManagerOperationalAccess();
    const parsed=settingsSchema.safeParse(await request.json().catch(()=>null));
    if(!parsed.success)return respond({error:"Check the ingredient and portion settings."},400);
    const data=parsed.data;
    const result=await prisma.$transaction(async tx=>{
      if(data.action==="REGISTER_STORE_ITEM"){
        const outlets=sharedInventoryStores(await tx.outlet.findMany({where:{propertyId:account.propertyId},select:outletSelect,orderBy:{id:"asc"}}));
        const store=outlets.find(item=>item.id===data.outletId&&item.type!=="RESTAURANT");
        if(!store)return false;
        const product=await tx.product.findFirst({where:{
          id:data.productId,active:true,propertyId:account.propertyId,
          ...(store.type==="BAR"?{productionClass:"DRINK" as const}:{}),
        },select:{name:true,sku:true}});
        if(!product||product.sku.startsWith(ingredientSkuPrefix)||(store.type!=="HOTEL"&&product.sku.startsWith("LODGING-")))return false;
        const stock=await tx.inventoryItem.upsert({
          where:{outletId_productId:{outletId:store.id,productId:data.productId}},
          create:{outletId:store.id,productId:data.productId,unit:store.type==="BAR"?"bottle/can":"unit"},
          update:{archivedAt:null},
        });
        await tx.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Inventory",action:"REGISTER_STOCK_ITEM",
          status:"Success",entityType:"InventoryItem",entityId:stock.id,description:`Registered ${product.name} in ${store.name}`}});
        return true;
      }
      const outlet=await tx.outlet.findFirst({where:{id:data.outletId,propertyId:account.propertyId,type:"RESTAURANT"},select:{id:true}});
      if(!outlet)return false;
      if(data.action==="ADD_INGREDIENT"){
        const prior=await tx.product.findFirst({where:{
          propertyId:account.propertyId,sku:{startsWith:ingredientSkuPrefix},name:{equals:data.name,mode:"insensitive"},
        },select:{id:true,inventory:{where:{outletId:outlet.id},select:{id:true,archivedAt:true,unit:true}}}});
        if(prior){
          const archived=prior.inventory[0];
          if(!archived?.archivedAt)return false;
          if(archived.unit!==data.unit)await tx.stockMovement.updateMany({
            where:{inventoryItemId:archived.id,recordedUnit:null},data:{recordedUnit:archived.unit},
          });
          await tx.inventoryItem.update({where:{id:archived.id},data:{archivedAt:null,unit:data.unit,version:{increment:1}}});
          await tx.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Inventory",action:"RESTORE_INGREDIENT",status:"Success",entityType:"InventoryItem",entityId:archived.id,description:`Restored ${data.name} in ${data.unit}`}});
          return true;
        }
        const ingredient=await tx.product.create({
          data:{propertyId:account.propertyId,name:data.name,sku:ingredientSkuPrefix+randomUUID(),
            category:"Kitchen ingredients",priceMinor:0},
          select:{id:true},
        });
        await tx.inventoryItem.create({data:{outletId:outlet.id,productId:ingredient.id,unit:data.unit}});
        await tx.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Inventory",action:"ADD_INGREDIENT",
          status:"Success",entityType:"Product",entityId:ingredient.id,description:`Added ${data.name} in ${data.unit}`}});
        return true;
      }
      if(data.action==="EDIT_UNIT"){
        const row=await tx.inventoryItem.findFirst({where:{
          outletId:outlet.id,productId:data.productId,archivedAt:null,
          product:{propertyId:account.propertyId,active:true,sku:{startsWith:ingredientSkuPrefix}},
        },include:{product:{select:{name:true}}}});
        if(!row||row.unit!==data.expectedUnit)return "The current unit changed. Refresh and try again.";
        if(row.unit===data.unit)return true;
        const factor=new Prisma.Decimal(data.factor);
        const quantity=row.quantity.mul(factor);
        const reorderLevel=row.reorderLevel.mul(factor);
        const portionsPerUnit=row.portionsPerUnit?.div(factor).toDecimalPlaces(6);
        const canStoreQuantity=(value:Prisma.Decimal)=>value.decimalPlaces()<=3&&value.lt(100000000000);
        if(!canStoreQuantity(quantity)||!canStoreQuantity(reorderLevel)||
          (portionsPerUnit&&(portionsPerUnit.lte(0)||portionsPerUnit.gte(100000000)))){
          return "This conversion exceeds stock or yield precision. Choose a unit that fits the recorded values.";
        }
        await tx.stockMovement.updateMany({
          where:{inventoryItemId:row.id,recordedUnit:null},data:{recordedUnit:row.unit},
        });
        await tx.inventoryItem.update({where:{id:row.id},data:{
          unit:data.unit,quantity,reorderLevel,portionsPerUnit,version:{increment:1},
        }});
        const reference=`UNIT-${randomUUID()}`;
        await tx.stockMovement.create({data:{
          reference,idempotencyKey:reference,inventoryItemId:row.id,outletId:outlet.id,staffId:account.id,
          type:"COUNT",quantity:0,countedQuantity:quantity,recordedUnit:data.unit,
          reason:`Unit changed from ${row.unit} to ${data.unit}`,
        }});
        await tx.auditLog.create({data:{
          propertyId:account.propertyId,userId:account.id,module:"Inventory",action:"EDIT_STOCK_UNIT",
          status:"Success",entityType:"InventoryItem",entityId:row.id,description:`${row.product.name} stock unit changed from ${row.unit} to ${data.unit}`,
          before:{unit:row.unit,quantity:row.quantity.toString()},
          after:{unit:data.unit,quantity:quantity.toString(),factor:data.factor},
        }});
        return true;
      }
      const productIds=[...new Set(data.portionProductIds)].sort();
      const [row,menuCount]=await Promise.all([
        tx.inventoryItem.findFirst({
          where:{outletId:outlet.id,productId:data.productId,product:{propertyId:account.propertyId,active:true,sku:{startsWith:ingredientSkuPrefix}}},
          include:{product:{select:{name:true}}},
        }),
        tx.product.count({where:{id:{in:productIds},propertyId:account.propertyId,active:true,productionClass:"FOOD"}}),
      ]);
      if(!row||menuCount!==productIds.length)return false;
      const portionsPerUnit=new Prisma.Decimal(data.portions).div(data.baseQuantity).toDecimalPlaces(6);
      if(portionsPerUnit.lte(0)||portionsPerUnit.gte(100000000))return false;
      const reset=!row.portionsPerUnit?.eq(portionsPerUnit)||JSON.stringify([...row.portionProductIds].sort())!==JSON.stringify(productIds);
      const notify=!reset&&!row.portionAlertSent&&row.quantity.gt(0)
        &&yieldThresholdReached(row.servedPortions,row.expectedPortions,data.alertPercentage);
      await tx.inventoryItem.update({
        where:{id:row.id},
        data:{portionsPerUnit,portionProductIds:productIds,alertPercentage:data.alertPercentage,
          ...(reset?{expectedPortions:row.quantity.mul(portionsPerUnit),servedPortions:0,portionAlertSent:false,yieldRun:{increment:1}}
            :notify?{portionAlertSent:true}:{}),
        },
      });
      await tx.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Inventory",action:"CONFIGURE_INGREDIENT_YIELD",
        status:"Success",entityType:"InventoryItem",entityId:row.id,description:`Updated yield and alert for ${row.product.name}`,
        after:{portionsPerUnit:portionsPerUnit.toString(),alertPercentage:data.alertPercentage,productIds,reset}}});
      if(notify)await notifyIngredientYield(tx,{
        propertyId:account.propertyId,outletId:outlet.id,id:row.id,name:row.product.name,
        served:row.servedPortions,expected:row.expectedPortions,percentage:data.alertPercentage,
      });
      return true;
    },{isolationLevel:"Serializable"});
    if(typeof result==="string")return respond({error:result},409);
    return result ? respond({saved:true}) : respond({error:"Select valid menu items and an ingredient in this kitchen. Ingredient names must be unique."},409);
  }catch(error){
    return respond({error:"Could not save the ingredient settings."},authorizationStatus(error)??503);
  }
}

const correctionSchema = z.object({
  id: z.string().min(1),
  expected: z.object({ quantity: decimalQuantity, cost: z.number().int().nonnegative(), reason: z.string().nullable() }),
  correctionReason: z.string().trim().min(2).max(160),
  replacement: z.object({
    quantity: decimalQuantity.refine(quantity => quantity > 0),
    cost: z.number().int().nonnegative().max(10_000_000_000),
    reason: z.string().trim().min(2).max(240),
  }).optional(),
});

export async function PATCH(request: Request) {
  try {
    const account = await requireManagerOperationalAccess();
    const parsed = correctionSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return respond({ error: "Check the purchase details and enter a correction reason." }, 400);
    const { id, expected, replacement, correctionReason } = parsed.data;
    const result = await prisma.$transaction(async tx => {
      const purchase = await tx.stockMovement.findFirst({
        where: { id, outlet: { propertyId: account.propertyId }, type: "RECEIPT", purchaseCostMinor: { not: null },
          idempotencyKey: { startsWith: `stock-entry:${account.propertyId}:` } },
        include: { inventoryItem: { include: { product: { select: { sku: true, name: true } } } } },
      });
      if (!purchase || purchase.purchaseCostMinor === null) return "This purchase is no longer available.";
      if (!purchase.quantity.eq(expected.quantity) || purchase.purchaseCostMinor !== BigInt(expected.cost) || purchase.reason !== expected.reason)
        return "The purchase changed. Reload stock history before editing it.";
      const stock = purchase.inventoryItem;
      if (stock.archivedAt) return "This stock item was deleted. Its purchase remains in the audit history.";
      if (replacement && !stock.product.sku.startsWith(ingredientSkuPrefix) && !Number.isInteger(replacement.quantity))
        return "Enter a whole number of stock units.";
      const delta = new Prisma.Decimal(replacement?.quantity ?? 0).minus(purchase.quantity);
      if (!delta.isZero()) {
        const laterCount = await tx.stockMovement.findFirst({
          where: { inventoryItemId: stock.id, type: "COUNT", createdAt: { gte: purchase.createdAt } }, select: { id: true },
        });
        if (laterCount) return "A later physical count already set this stock balance. Record a new count to correct the balance.";
        if (stock.quantity.plus(delta).lt(0)) return "This change would make stock negative. Check the remaining quantity.";
        const yieldChange = stock.portionsPerUnit ? delta.mul(stock.portionsPerUnit) : null;
        await tx.inventoryItem.update({
          where: { id: stock.id },
          data: { quantity: { increment: delta }, version: { increment: 1 },
            ...(yieldChange ? { expectedPortions: Prisma.Decimal.max(stock.servedPortions, stock.expectedPortions.plus(yieldChange)) } : {}) },
        });
      }
      await tx.stockMovement.update({
        where: { id },
        data: replacement ? { quantity: replacement.quantity, purchaseCostMinor: replacement.cost, reason: replacement.reason }
          : { quantity: 0, purchaseCostMinor: null, reason: "Voided purchase" },
      });
      await tx.auditLog.create({ data: {
        propertyId: account.propertyId, userId: account.id, module: "Inventory",
        action: replacement ? "EDIT_STOCK_PURCHASE" : "VOID_STOCK_PURCHASE", status: "Success",
        entityType: "StockMovement", entityId: purchase.id,
        description: `${replacement ? "Edited" : "Voided"} ${purchase.reference} for ${stock.product.name}`,
        before: { quantity: purchase.quantity.toString(), purchaseCostMinor: purchase.purchaseCostMinor.toString(),
          reason: purchase.reason, outletId: purchase.outletId, recordedBy: purchase.staffId, recordedAt: purchase.createdAt.toISOString() },
        after: { replacement: replacement ?? null, correctionReason, stockQuantity: stock.quantity.plus(delta).toString() },
      } });
      return null;
    }, { isolationLevel: "Serializable" });
    return result ? respond({ error: result }, 409) : respond({ saved: true });
  } catch (error) {
    return respond({ error: "Could not confirm the correction. Reload stock history before retrying." }, authorizationStatus(error) ?? 503);
  }
}

export async function DELETE(request: Request) {
  try {
    const account = await requireManagerOperationalAccess();
    const parsed = z.object({ id: z.string().min(1), reason: z.string().trim().min(2).max(160) })
      .safeParse(await request.json().catch(() => null));
    if (!parsed.success) return respond({ error: "Select a stock item and enter a reason." }, 400);
    const { id, reason } = parsed.data;
    const removed = await prisma.$transaction(async tx => {
      const item = await tx.inventoryItem.findFirst({
        where: { id, archivedAt: null, outlet: { propertyId: account.propertyId } },
        include: { product: { select: { name: true } }, outlet: { select: { name: true } } },
      });
      if (!item) return false;
      await tx.inventoryItem.update({ where: { id }, data: {
        archivedAt: new Date(), quantity: 0, expectedPortions: 0, servedPortions: 0,
        portionAlertSent: false, version: { increment: 1 },
      } });
      await tx.auditLog.create({ data: {
        propertyId: account.propertyId, userId: account.id, module: "Inventory", action: "DELETE_STOCK_ITEM",
        status: "Success", entityType: "InventoryItem", entityId: id,
        description: `Deleted ${item.product.name} from ${item.outlet.name} stock`,
        before: { productId: item.productId, outletId: item.outletId, quantity: item.quantity.toString(),
          unit: item.unit, reorderLevel: item.reorderLevel.toString(), expectedPortions: item.expectedPortions.toString(),
          servedPortions: item.servedPortions.toString() },
        after: { reason, quantity: 0 },
      } });
      return true;
    }, { isolationLevel: "Serializable" });
    return removed ? respond({ deleted: true }) : respond({ error: "This stock item is already removed or unavailable." }, 404);
  } catch (error) {
    return respond({ error: "Could not delete this stock item." }, authorizationStatus(error) ?? 503);
  }
}
