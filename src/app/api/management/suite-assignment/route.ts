import {z} from "zod";
import {authorizationStatus,requireManagerOperationalAccess} from "@/lib/authorization";
import {hotelRoomNumbers} from "@/lib/hotel-room-types";
import {prisma} from "@/lib/prisma";

const headers={"Cache-Control":"private, no-store"};
const schema=z.object({reservationId:z.string().min(1).max(80),roomId:z.string().min(1).max(80)});
const activeStatuses=["PENDING","CONFIRMED","CHECKED_IN"] as const;
const suiteFilter={
  number:{in:hotelRoomNumbers},roomType:{name:"Suite"},status:{notIn:["OCCUPIED","CLEANING","OUT_OF_SERVICE"]},
} as const;

function respond(body:object,status=200){
  return Response.json(body,{headers,status});
}

export async function GET(){
  try{
    const {propertyId}=await requireManagerOperationalAccess();
    const hotel={propertyId,type:"HOTEL" as const};
    const [rooms,reservations]=await Promise.all([
      prisma.room.findMany({
        where:{...suiteFilter,status:{notIn:[...suiteFilter.status.notIn]},outlet:hotel},
        select:{id:true,number:true},orderBy:{number:"asc"},
      }),
      prisma.reservation.findMany({
        where:{status:"CONFIRMED",checkOutAt:{gt:new Date()},room:{outlet:hotel},
          orders:{none:{serviceType:"LODGING",status:"COMPLETED"}}},
        select:{id:true,reference:true,roomId:true,room:{select:{number:true}}},
        orderBy:{checkInAt:"asc"},take:150,
      }),
    ]);
    return respond({rooms,reservations});
  }catch(error){
    return respond({error:"Suite assignments are unavailable."},authorizationStatus(error)??503);
  }
}

export async function POST(request:Request){
  try{
    const actor=await requireManagerOperationalAccess();
    const parsed=schema.safeParse(await request.json().catch(()=>null));
    if(!parsed.success)return respond({error:"Choose a confirmed reservation and a suite."},400);
    const {reservationId,roomId}=parsed.data;
    const hotel={propertyId:actor.propertyId,type:"HOTEL" as const};
    return await prisma.$transaction(async tx=>{
      const stay=await tx.reservation.findFirst({
        where:{id:reservationId,status:"CONFIRMED",checkOutAt:{gt:new Date()},room:{outlet:hotel},
          orders:{none:{serviceType:"LODGING",status:"COMPLETED"}}},
        select:{id:true,roomId:true,version:true,reference:true,checkInAt:true,checkOutAt:true,room:{select:{outletId:true}}},
      });
      if(!stay)return respond({error:"Choose a confirmed reservation with no completed lodging payment."},409);
      const suite=await tx.room.findFirst({
        where:{...suiteFilter,status:{notIn:[...suiteFilter.status.notIn]},id:roomId,outletId:stay.room.outletId,outlet:hotel},
        select:{id:true,number:true},
      });
      if(!suite)return respond({error:"That suite is unavailable. Choose another room or check its status."},409);
      if(suite.id===stay.roomId)return respond({room:suite.number});
      const overlap=await tx.reservation.findFirst({
        where:{roomId:suite.id,id:{not:stay.id},status:{in:[...activeStatuses]},checkInAt:{lt:stay.checkOutAt},checkOutAt:{gt:stay.checkInAt}},
        select:{id:true},
      });
      if(overlap)return respond({error:"The suite is already booked for those dates."},409);
      const updated=await tx.reservation.updateMany({
        where:{id:stay.id,version:stay.version,status:"CONFIRMED"},data:{roomId:suite.id,version:{increment:1}},
      });
      if(!updated.count)return respond({error:"The reservation changed. Refresh and try again."},409);
      await tx.auditLog.create({data:{
        propertyId:actor.propertyId,userId:actor.id,module:"Reservations",action:"ASSIGN_SUITE",status:"Success",
        entityType:"Reservation",entityId:stay.id,description:`${stay.reference} assigned to Suite ${suite.number}`,
        before:{roomId:stay.roomId},after:{roomId:suite.id},
      }});
      return respond({room:suite.number});
    },{isolationLevel:"Serializable"});
  }catch(error){
    return respond({error:"Couldn’t confirm the suite assignment. Refresh and try again."},authorizationStatus(error)??503);
  }
}
