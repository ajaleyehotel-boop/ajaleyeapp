import {NextResponse} from "next/server";
import {z} from "zod";
import {authorizationStatus,requireManagerOperationalAccess} from "@/lib/authorization";
import {hotelRoomNumbers,hotelRoomTypeForNumber,hotelRoomTypes} from "@/lib/hotel-room-types";
import {prisma} from "@/lib/prisma";

const headers={"Cache-Control":"private, no-store"};
const roomNumbers=hotelRoomNumbers;
const typeNames=hotelRoomTypes.map(type=>type.name);
const schema=z.object({rooms:z.array(z.object({number:z.enum(roomNumbers as [string,...string[]]),typeName:z.enum(typeNames as [typeof typeNames[number],...typeof typeNames])})).length(19)}).superRefine((value,ctx)=>{if(new Set(value.rooms.map(room=>room.number)).size!==19)ctx.addIssue({code:"custom",message:"Every room from 101 to 119 is required."})});

export async function GET(){
 try{const account=await requireManagerOperationalAccess();const hotel=await prisma.outlet.findFirst({where:{propertyId:account.propertyId,type:"HOTEL"},select:{id:true}});const rooms=hotel?await prisma.room.findMany({where:{outletId:hotel.id,number:{in:roomNumbers}},select:{number:true,roomType:{select:{name:true}}},orderBy:{number:"asc"}}):[];const mapping=new Map(rooms.map(room=>[room.number,room.roomType.name]));return NextResponse.json({roomNumbers,roomTypes:typeNames,rooms:roomNumbers.map(number=>({number,typeName:mapping.get(number)??hotelRoomTypeForNumber(number)??""}))},{headers})}
 catch(error){const status=authorizationStatus(error)??500;return NextResponse.json({error:status===401?"Unauthorized":status===403?"Forbidden":"Room configuration is unavailable."},{status,headers})}
}

export async function PATCH(request:Request){
 try{const account=await requireManagerOperationalAccess();const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Assign a room type to every room from 101 to 119."},{status:400,headers});const hotel=await prisma.outlet.findFirst({where:{propertyId:account.propertyId,type:"HOTEL"},select:{id:true}});if(!hotel)return NextResponse.json({error:"A hotel outlet must be configured first."},{status:409,headers});await prisma.$transaction(async tx=>{const types=new Map<string,string>();for(const name of typeNames){const roomType=await tx.roomType.upsert({where:{propertyId_name:{propertyId:account.propertyId,name}},update:{},create:{propertyId:account.propertyId,name,baseRateMinor:0},select:{id:true}});types.set(name,roomType.id)}for(const room of parsed.data.rooms)await tx.room.upsert({where:{outletId_number:{outletId:hotel.id,number:room.number}},update:{roomTypeId:types.get(room.typeName)!},create:{outletId:hotel.id,number:room.number,roomTypeId:types.get(room.typeName)!}});await tx.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Hotel",action:"UPDATE_ROOM_CONFIGURATION",status:"Success",entityType:"Room",entityId:hotel.id,description:"Assigned room types to rooms 101–119"}})});return NextResponse.json({saved:true},{headers})}
 catch(error){const status=authorizationStatus(error)??500;return NextResponse.json({error:status===401?"Unauthorized":status===403?"Forbidden":"Room configuration could not be saved."},{status,headers})}
}
