import {NextResponse} from "next/server";
import {z} from "zod";
import {authorizationStatus,requireManagerOperationalAccess} from "@/lib/authorization";
import {prisma} from "@/lib/prisma";

const headers={"Cache-Control":"private, no-store"};
const updateSchema=z.object({productId:z.string().min(1),packageSize:z.number().int().min(1).max(1000),costPriceMinor:z.number().int().min(0),sellingPriceMinor:z.number().int().min(0)});

export async function GET(){
 try{const account=await requireManagerOperationalAccess();const products=await prisma.product.findMany({where:{propertyId:account.propertyId,active:true},select:{id:true,name:true,sku:true,category:true,packageSize:true,costPriceMinor:true,priceMinor:true},orderBy:[{category:"asc"},{name:"asc"}]});return NextResponse.json({products:products.map(product=>({...product,costPriceMinor:Number(product.costPriceMinor),sellingPriceMinor:Number(product.priceMinor)}))},{headers})}
 catch(error){const status=authorizationStatus(error)??500;return NextResponse.json({error:status===401?"Unauthorized":status===403?"Forbidden":"Prices are unavailable."},{status,headers})}
}

export async function PATCH(request:Request){
 try{const account=await requireManagerOperationalAccess();const parsed=updateSchema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Enter valid pack, cost and selling prices."},{status:400,headers});const existing=await prisma.product.findFirst({where:{id:parsed.data.productId,propertyId:account.propertyId,active:true},select:{id:true,name:true}});if(!existing)return NextResponse.json({error:"Product not found."},{status:404,headers});await prisma.$transaction([prisma.product.update({where:{id:existing.id},data:{packageSize:parsed.data.packageSize,costPriceMinor:parsed.data.costPriceMinor,priceMinor:parsed.data.sellingPriceMinor}}),prisma.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Inventory",action:"UPDATE_PRODUCT_PRICES",status:"Success",entityType:"Product",entityId:existing.id,description:`Updated protected cost and selling prices for ${existing.name}`}})]);return NextResponse.json({saved:true},{headers})}
 catch(error){const status=authorizationStatus(error)??500;return NextResponse.json({error:status===401?"Unauthorized":status===403?"Forbidden":"Prices could not be updated."},{status,headers})}
}
