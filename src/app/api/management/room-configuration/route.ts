import {NextResponse} from "next/server";
import {z} from "zod";
import {authorizationStatus,requireManagerOperationalAccess} from "@/lib/authorization";
import {defaultRoomRatesMinor,hotelRoomNumbers,hotelRoomTypeForNumber,hotelRoomTypes} from "@/lib/hotel-room-types";
import {prisma} from "@/lib/prisma";

const headers={"Cache-Control":"private, no-store"};
const roomNumbers=hotelRoomNumbers;
const typeNames=hotelRoomTypes.map(type=>type.name);
const roomTypeName = z.string().trim().min(1).max(60);
const positiveRate = z.number().int().positive().safe();
const schema = z.object({
 rooms: z.array(z.object({ number: z.enum(roomNumbers as [string, ...string[]]), typeName: roomTypeName, displayName: z.string().trim().max(60).optional() })).length(roomNumbers.length),
 customTypes: z.array(z.object({ name: roomTypeName, rateMinor: positiveRate })).max(roomNumbers.length).default([]),
}).refine(value => new Set(value.rooms.map(room => room.number)).size === roomNumbers.length);

class RoomTypeError extends Error {}

export async function GET(){
 try{const account=await requireManagerOperationalAccess();const hotel=await prisma.outlet.findFirst({where:{propertyId:account.propertyId,type:"HOTEL"},select:{id:true}});const rooms=hotel?await prisma.room.findMany({where:{outletId:hotel.id,number:{in:roomNumbers}},select:{number:true,displayName:true,roomType:{select:{name:true}}},orderBy:{number:"asc"}}):[];const mapping=new Map(rooms.map(room=>[room.number,room]));const rates=await prisma.roomType.findMany({where:{propertyId:account.propertyId},select:{name:true,baseRateMinor:true},orderBy:{name:"asc"}});return NextResponse.json({roomNumbers,canEditNames:account.role==="OWNER",roomTypes:[...new Set([...typeNames,...rates.map(rate=>rate.name)])],ratesMinor:{...defaultRoomRatesMinor,...Object.fromEntries(rates.map(rate=>[rate.name,Number(rate.baseRateMinor)]))},rooms:roomNumbers.map(number=>({number,typeName:mapping.get(number)?.roomType.name??hotelRoomTypeForNumber(number)??"",displayName:mapping.get(number)?.displayName??null}))},{headers})}
 catch(error){const status=authorizationStatus(error)??500;return NextResponse.json({error:status===401?"Unauthorized":status===403?"Forbidden":"Room configuration is unavailable."},{status,headers})}
}

export async function PATCH(request: Request) {
 try {
  const account = await requireManagerOperationalAccess();
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Assign a valid type to every room and enter a positive rate for each new type." }, { status: 400, headers });
  const hotel = await prisma.outlet.findFirst({ where: { propertyId: account.propertyId, type: "HOTEL" }, select: { id: true } });
  if (!hotel) return NextResponse.json({ error: "A hotel outlet must be configured first." }, { status: 409, headers });
  const { rooms, customTypes } = parsed.data;
  if (account.role !== "OWNER" && rooms.some(room => room.displayName !== undefined)) {
   return NextResponse.json({ error: "Only the Owner can edit room names." }, { status: 403, headers });
  }
  await prisma.$transaction(async tx => {
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${account.propertyId}))`;
   const existing = await tx.roomType.findMany({ where: { propertyId: account.propertyId }, select: { id: true, name: true } });
   const types = new Map(existing.map(type => [type.name, type.id]));
   const names = new Set([...typeNames, ...types.keys()].map(name => name.toLowerCase()));
   const assigned = new Set(rooms.map(room => room.typeName));
   for (const { name, rateMinor } of customTypes) {
    if (names.has(name.toLowerCase())) throw new RoomTypeError(`Room type "${name}" already exists. Select it from the dropdown.`);
    if (!assigned.has(name)) continue;
    const type = await tx.roomType.create({ data: { propertyId: account.propertyId, name, baseRateMinor: BigInt(rateMinor) } });
    names.add(name.toLowerCase());
    types.set(name, type.id);
   }
   for (const name of typeNames) {
    if (types.has(name)) continue;
    const type = await tx.roomType.upsert({
     where: { propertyId_name: { propertyId: account.propertyId, name } }, update: {},
     create: { propertyId: account.propertyId, name, baseRateMinor: defaultRoomRatesMinor[name] },
    });
    types.set(name, type.id);
   }
   for (const room of rooms) {
    const roomTypeId = types.get(room.typeName);
    if (!roomTypeId) throw new RoomTypeError(`Room type "${room.typeName}" is unavailable.`);
    const name = room.displayName === undefined ? {} : { displayName: room.displayName || null };
    await tx.room.upsert({
     where: { outletId_number: { outletId: hotel.id, number: room.number } },
     update: { roomTypeId, ...name },
     create: { outletId: hotel.id, number: room.number, roomTypeId, ...name },
    });
   }
   await tx.auditLog.create({ data: { propertyId: account.propertyId, userId: account.id, module: "Hotel", action: "UPDATE_ROOM_CONFIGURATION", status: "Success", entityType: "Room", entityId: hotel.id, description: "Updated room types and room names", after: { rooms, customTypes: customTypes.filter(type => assigned.has(type.name)) } } });
  });
  return NextResponse.json({ saved: true }, { headers });
 } catch (error) {
  const status = authorizationStatus(error) ?? (error instanceof RoomTypeError ? 409 : 500);
  return NextResponse.json({ error: error instanceof RoomTypeError ? error.message : status === 401 ? "Unauthorized" : status === 403 ? "Forbidden" : "Room configuration could not be saved." }, { status, headers });
 }
}

const ratesSchema = z.object({ ratesMinor: z.record(roomTypeName, positiveRate) })
 .refine(({ ratesMinor }) => typeNames.every(name => Object.hasOwn(ratesMinor, name)));

export async function PUT(request:Request){
 try{
  const account=await requireManagerOperationalAccess();
  const parsed=ratesSchema.safeParse(await request.json().catch(()=>null));
  if(!parsed.success)return NextResponse.json({error:"Enter a positive nightly rate for each room type."},{status:400,headers});
  const {ratesMinor}=parsed.data;
  await prisma.$transaction(async tx=>{
   const previousRates=await tx.roomType.findMany({where:{propertyId:account.propertyId,name:{in:Object.keys(ratesMinor)}},select:{name:true,baseRateMinor:true}});
   const known = new Set<string>([...typeNames, ...previousRates.map(rate => rate.name)]);
   for(const name of Object.keys(ratesMinor)){
    if (!known.has(name)) throw new RoomTypeError(`Room type "${name}" is unavailable.`);
    const baseRateMinor=BigInt(ratesMinor[name]);
    await tx.roomType.upsert({
     where:{propertyId_name:{propertyId:account.propertyId,name}},
     update:{baseRateMinor},
     create:{propertyId:account.propertyId,name,baseRateMinor},
    });
   }
   await tx.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Hotel",action:"UPDATE_ROOM_RATES",status:"Success",entityType:"Property",entityId:account.propertyId,description:"Updated nightly room rates",before:{ratesMinor:Object.fromEntries(previousRates.map(rate=>[rate.name,rate.baseRateMinor.toString()]))},after:{ratesMinor}}});
  });
  return NextResponse.json({saved:true},{headers});
 }catch(error){
  const status=authorizationStatus(error)??500;
  return NextResponse.json({error:status===401?"Unauthorized":status===403?"Forbidden":"Room rates could not be saved."},{status,headers});
 }
}
