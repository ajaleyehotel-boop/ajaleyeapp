import { saleProductFilter } from "@/lib/stock-units";
import {NextResponse} from "next/server";
import {z} from "zod";
import {authorizationStatus,requireManagerOperationalAccess} from "@/lib/authorization";
import {emitOperationalEvents,operationalAudience} from "@/lib/operational-events";
import {prisma} from "@/lib/prisma";
import {randomUUID} from "node:crypto";

const headers={"Cache-Control":"private, no-store"};
const prices=z.object({
  packageSize:z.number().int().min(1).max(1000).optional(),
  costPriceMinor:z.number().int().min(0).max(10_000_000_000).optional(),
  sellingPriceMinor:z.number().int().min(0).max(10_000_000_000),
});
const catalogueDetails=z.object({
  name:z.string().trim().min(1).max(160),
  category:z.string().trim().min(1).max(100),
  productionClass:z.enum(["FOOD","DRINK"]),
});
const createSchema=prices.extend(catalogueDetails.shape);
const updateSchema=prices.extend(catalogueDetails.partial().shape).extend({productId:z.string().min(1)});
const removeSchema=z.object({productId:z.string().min(1)});
const renameCategorySchema=z.object({
  category:catalogueDetails.shape.category,
  newCategory:catalogueDetails.shape.category,
  productionClass:catalogueDetails.shape.productionClass,
});

export async function GET(){
  try{
    const account=await requireManagerOperationalAccess();
    const products=await prisma.product.findMany({
      where:{propertyId:account.propertyId,active:true,...saleProductFilter},
      select:{id:true,name:true,sku:true,category:true,productionClass:true,packageSize:true,costPriceMinor:true,priceMinor:true},
      orderBy:[{category:"asc"},{name:"asc"}],
    });
    const drinks=products.filter(product=>product.productionClass==="DRINK");
    const bars=drinks.length ? await prisma.outlet.findMany({
      where:{propertyId:account.propertyId,type:{in:["BAR","LOUNGE"]}},select:{id:true,type:true,code:true},orderBy:{id:"asc"},
    }) : [];
    const inventory=bars.length ? await prisma.inventoryItem.findMany({
      where:{outletId:{in:bars.map(bar=>bar.id)},archivedAt:null,productId:{in:drinks.map(product=>product.id)}},
      select:{productId:true,quantity:true,reorderLevel:true,unit:true},
    }) : [];
    const stockByProduct=new Map<string, Map<string, {quantity:number;reorderLevel:number;unit:string}>>();
    for(const item of inventory){
      const balances=stockByProduct.get(item.productId)??new Map();
      const unit=item.unit?.trim()||"bottles / cans";
      const key=unit.toLowerCase();
      const total=balances.get(key)??{unit,quantity:0,reorderLevel:0};
      total.quantity+=Number(item.quantity);
      total.reorderLevel+=Number(item.reorderLevel);
      balances.set(key,total);
      stockByProduct.set(item.productId,balances);
    }
    return NextResponse.json({
      sharedBarConfigured:bars.length>0,
      products:products.map(({costPriceMinor,priceMinor,...product})=>{
        const stock=[...(stockByProduct.get(product.id)?.values()??[])];
        return {...product,costPriceMinor:Number(costPriceMinor),sellingPriceMinor:Number(priceMinor),
          barStock:stock[0]??null,barBalances:stock};
      }),
    },{headers});
  }catch(error){
    const status=authorizationStatus(error)??500;
    return NextResponse.json({error:status===401?"Unauthorized":status===403?"Forbidden":"Prices are unavailable."},{status,headers});
  }
}

export async function POST(request:Request){
  try{
    const account=await requireManagerOperationalAccess();
    const parsed=createSchema.safeParse(await request.json().catch(()=>null));
    if(!parsed.success)return NextResponse.json({error:"Enter an item name, category, type and a valid selling price."},{status:400,headers});
    const {sellingPriceMinor,...details}=parsed.data;
    const product=await prisma.$transaction(async tx=>{
      const created=await tx.product.create({
        data:{...details,priceMinor:sellingPriceMinor,propertyId:account.propertyId,sku:`MENU-${randomUUID().toUpperCase()}`},
        select:{id:true,sku:true,packageSize:true},
      });
      await tx.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Inventory",action:"CREATE_MENU_ITEM",status:"Success",entityType:"Product",entityId:created.id,description:`Added ${details.name} to the active menu`}});
      await emitOperationalEvents(tx,operationalAudience(account.propertyId,"Product",created.id,"CATALOG_ITEM_ADDED",Math.floor(Date.now()/1000),{staffBroadcast:true,ownerFinancial:true}));
      return created;
    });
    return NextResponse.json({product:{...details,...product,sellingPriceMinor}},{status:201,headers});
  }catch(error){
    const status=authorizationStatus(error)??500;
    return NextResponse.json({error:status===401?"Unauthorized":status===403?"Forbidden":"The menu item could not be added."},{status,headers});
  }
}

export async function PATCH(request:Request){
  try{
    const account=await requireManagerOperationalAccess();
    const parsed=updateSchema.safeParse(await request.json().catch(()=>null));
    if(!parsed.success)return NextResponse.json({error:"Check the menu item details and selling price."},{status:400,headers});
    const existing=await prisma.product.findFirst({
      where:{id:parsed.data.productId,propertyId:account.propertyId,active:true,...saleProductFilter},
      select:{id:true,name:true},
    });
    if(!existing)return NextResponse.json({error:"Product not found."},{status:404,headers});
    const recordVersion=Math.floor(Date.now()/1000);
    const {productId,sellingPriceMinor,...details}=parsed.data;
    await prisma.$transaction(async tx=>{
      await tx.product.update({where:{id:productId,propertyId:account.propertyId,active:true},data:{...details,priceMinor:sellingPriceMinor}});
      await tx.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Inventory",action:"UPDATE_PRODUCT_PRICES",status:"Success",entityType:"Product",entityId:existing.id,description:`Updated catalogue details for ${existing.name}`}});
      await emitOperationalEvents(tx,operationalAudience(account.propertyId,"Product",existing.id,"CATALOG_PRICE_UPDATED",recordVersion,{staffBroadcast:true,ownerFinancial:true}));
    });
    return NextResponse.json({saved:true},{headers});
  }catch(error){
    const status=authorizationStatus(error)??500;
    return NextResponse.json({error:status===401?"Unauthorized":status===403?"Forbidden":"Prices could not be updated."},{status,headers});
  }
}

export async function DELETE(request:Request){
  try{
    const account=await requireManagerOperationalAccess();
    const parsed=removeSchema.safeParse(await request.json().catch(()=>null));
    if(!parsed.success)return NextResponse.json({error:"Choose a valid menu item."},{status:400,headers});
    const existing=await prisma.product.findFirst({
      where:{id:parsed.data.productId,propertyId:account.propertyId,active:true,productionClass:{in:["FOOD","DRINK"]}},
      select:{id:true,name:true},
    });
    if(!existing)return NextResponse.json({error:"Menu item not found."},{status:404,headers});
    const recordVersion=Math.floor(Date.now()/1000);
    await prisma.$transaction(async tx=>{
      await tx.product.update({where:{id:existing.id,propertyId:account.propertyId,active:true,productionClass:{in:["FOOD","DRINK"]}},data:{active:false}});
      await tx.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Inventory",action:"DEACTIVATE_MENU_ITEM",status:"Success",entityType:"Product",entityId:existing.id,description:`Removed ${existing.name} from the active menu`}});
      await emitOperationalEvents(tx,operationalAudience(account.propertyId,"Product",existing.id,"CATALOG_ITEM_REMOVED",recordVersion,{staffBroadcast:true,ownerFinancial:true}));
    });
    return NextResponse.json({removed:true},{headers});
  }catch(error){
    const status=authorizationStatus(error)??500;
    return NextResponse.json({error:status===401?"Unauthorized":status===403?"Forbidden":"The menu item could not be removed."},{status,headers});
  }
}

export async function PUT(request:Request){
  try{
    const account=await requireManagerOperationalAccess();
    const parsed=renameCategorySchema.safeParse(await request.json().catch(()=>null));
    if(!parsed.success||parsed.data.category===parsed.data.newCategory){
      return NextResponse.json({error:"Choose a category and enter a different name."},{status:400,headers});
    }
    const {category,newCategory,productionClass}=parsed.data;
    const count=await prisma.$transaction(async tx=>{
      const changed=await tx.product.updateMany({
        where:{propertyId:account.propertyId,active:true,category,productionClass},
        data:{category:newCategory},
      });
      if(!changed.count)return 0;
      await tx.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Inventory",action:"RENAME_MENU_CATEGORY",status:"Success",entityType:"Product",description:`Moved ${changed.count} ${productionClass.toLowerCase()} items from ${category} to ${newCategory}`}});
      await emitOperationalEvents(tx,operationalAudience(account.propertyId,"Product",account.propertyId,"CATALOG_CATEGORY_UPDATED",Math.floor(Date.now()/1000),{staffBroadcast:true,ownerFinancial:true}));
      return changed.count;
    });
    return count ? NextResponse.json({count},{headers}) : NextResponse.json({error:"Category has no active items of this type."},{status:404,headers});
  }catch(error){
    const status=authorizationStatus(error)??500;
    return NextResponse.json({error:status===401?"Unauthorized":status===403?"Forbidden":"The category could not be updated."},{status,headers});
  }
}
