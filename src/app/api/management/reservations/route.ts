import { randomUUID } from "node:crypto";
import { z } from "zod";
import { authorizationStatus, requireManagerOperationalAccess } from "@/lib/authorization";
import { hotelRoomNumbers } from "@/lib/hotel-room-types";
import { operationalAudience, emitOperationalEvents } from "@/lib/operational-events";
import { orderDateKey } from "@/lib/staff-order-view";
import { nairaAmountSchema,reservationDepositsSchema } from "@/lib/reservation-deposits";
import { lodgingNights,lodgingPaymentStatus,recordPaidLodging } from "@/lib/lodging-amenities";
import { staffPaymentMethods } from "@/lib/staff-payment-method";
import { prisma } from "@/lib/prisma";

const booking = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(30),
  checkIn: z.string().date(),
  checkOut: z.string().date(),
  deposits:reservationDepositsSchema,
  roomIds: z.array(z.string().min(1)).min(1).max(hotelRoomNumbers.length),
}).refine(data => new Set(data.roomIds).size === data.roomIds.length);

export async function GET() {
  try {
    const { propertyId } = await requireManagerOperationalAccess();
    const rooms = await prisma.room.findMany({
      where: { outlet: { propertyId, type: "HOTEL" }, number: { in: hotelRoomNumbers }, status: { not: "OUT_OF_SERVICE" } },
      orderBy: { number: "asc" },
      select: { id: true, number: true, displayName: true, roomType: { select: { name: true,baseRateMinor:true } }, status: true },
    });
    return Response.json({ rooms:rooms.map(room=>({...room,roomType:{name:room.roomType.name},rateMinor:Number(room.roomType.baseRateMinor)})) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: "Could not load rooms." }, { status: authorizationStatus(error) ?? 500 });
  }
}

export async function POST(request: Request) {
  try {
    const account = await requireManagerOperationalAccess();
    const parsed = booking.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "Enter guest details, stay dates and a payment for every selected room." }, { status: 400 });
    const data = parsed.data;
    if (data.checkIn < orderDateKey(new Date().toISOString()) || data.checkOut <= data.checkIn) {
      return Response.json({ error: "Choose a check-out date after check-in. Check-in cannot be in the past." }, { status: 400 });
    }
    const checkInAt = new Date(`${data.checkIn}T14:00:00+01:00`);
    const checkOutAt = new Date(`${data.checkOut}T12:00:00+01:00`);
    const result = await prisma.$transaction(async tx => {
      const rooms = await tx.room.findMany({
        where: { id: { in: data.roomIds }, outlet: { propertyId: account.propertyId, type: "HOTEL" },
          number: { in: hotelRoomNumbers }, status: { not: "OUT_OF_SERVICE" } },
        select: { id: true, number: true, status: true,outletId:true,roomType:{select:{baseRateMinor:true}} },
      });
      if (rooms.length !== data.roomIds.length) return { error: "A selected room is unavailable." };
      const occupied = rooms.find(room => room.status === "OCCUPIED");
      if (occupied) return { error: `Room ${occupied.number} is occupied and cannot be reserved.` };
      const conflict = await tx.reservation.findFirst({
        where: { roomId: { in: data.roomIds }, status: { in: ["PENDING", "CONFIRMED", "CHECKED_IN"] },
          checkInAt: { lt: checkOutAt }, checkOutAt: { gt: checkInAt } },
        select: { room: { select: { number: true } } },
      });
      if (conflict) return { error: `Room ${conflict.room.number} is already reserved for those dates.` };

      const deposits=new Map(data.deposits.rooms.map(deposit=>[deposit.roomId,deposit]));
      const nights=lodgingNights(checkInAt,checkOutAt);
      if(deposits.size!==rooms.length||deposits.size!==data.deposits.rooms.length||rooms.some(room=>{
        const deposit=deposits.get(room.id);
        const total=room.roomType.baseRateMinor*BigInt(nights);
        return !deposit||BigInt(deposit.expectedTotalMinor)!==total||deposit.amountNaira>total;
      }))return {error:"Enter a payment for each room up to its current lodging total."};
      const guest = await tx.guest.create({ data: { propertyId: account.propertyId, name: data.name, phone: data.phone } });
      const references: string[] = [];
      for (const room of rooms) {
        const reference = `RES-${randomUUID().slice(0, 8).toUpperCase()}`;
        const reservation = await tx.reservation.create({
          data: { reference, roomId: room.id, guestId: guest.id, status: "CONFIRMED", checkInAt, checkOutAt },
        });
        const deposit=deposits.get(room.id)!;
        const total=BigInt(deposit.expectedTotalMinor);
        const receipt=await recordPaidLodging(tx,{
          reservationId:reservation.id,reference,propertyId:account.propertyId,outletId:room.outletId,guestId:guest.id,
          staffId:account.id,nights,lodgers:deposit.lodgers,nightlyRate:room.roomType.baseRateMinor,method:data.deposits.method,
          installment:{amountMinor:deposit.amountNaira,billedMinor:total,remainingMinor:total,verificationId:reservation.id},
        });
        await tx.auditLog.create({ data: {
          propertyId: account.propertyId, userId: account.id, module: "Reservations", action: "CREATE_RESERVATION",
          status: "Success", entityType: "Reservation", entityId: reservation.id,
          description: `Reserved Room ${room.number} and recorded payment for ${reference}`,
          after:{amountMinor:receipt.totalMinor,remainingMinor:receipt.remainingMinor,lodgers:deposit.lodgers},
        } });
        await emitOperationalEvents(tx, operationalAudience(account.propertyId, "Reservation", reservation.id,
          "RESERVATION_CREATED", reservation.version, { staffBroadcast: true }));
        references.push(reference);
      }
      return { references };
    }, { isolationLevel: "Serializable" });
    return Response.json(result, { status: "error" in result ? 409 : 201 });
  } catch (error) {
    const status = authorizationStatus(error);
    if (status) return Response.json({ error: "Manager or Owner sign-in is required." }, { status });
    if (error && typeof error === "object" && "code" in error && error.code === "P2034")
      return Response.json({ error: "Room availability changed. Check the rooms and try again." }, { status: 409 });
    return Response.json({ error: "The reservation could not be saved." }, { status: 500 });
  }
}

const installment=z.object({
  reservationId:z.string().min(1),requestId:z.uuid(),amountNaira:nairaAmountSchema.refine(amount=>amount>0n),
  method:z.enum(staffPaymentMethods),confirmed:z.literal("on"),lodgers:z.coerce.number().int().min(1).max(100),
});

export async function PATCH(request:Request){
  try{
    const account=await requireManagerOperationalAccess();
    const parsed=installment.safeParse(await request.json().catch(()=>null));
    if(!parsed.success)return Response.json({error:"Enter a positive amount and confirm receipt."},{status:400});
    const data=parsed.data;
    const result=await prisma.$transaction(async tx=>{
      const reservation=await tx.reservation.findFirst({
        where:{id:data.reservationId,room:{outlet:{propertyId:account.propertyId,type:"HOTEL"}}},
        include:{room:{include:{roomType:true}},orders:{include:{payments:{include:{refunds:true}}}}},
      });
      if(!reservation||!["PENDING","CONFIRMED","CHECKED_IN"].includes(reservation.status))return {error:"Choose a current reservation."};
      const key=`lodging-payment:${reservation.id}`;
      const order=reservation.orders.find(row=>row.idempotencyKey===key&&["OPEN","COMPLETED"].includes(row.status));
      if(order?.payments.some(payment=>payment.idempotencyKey===`${key}:${data.requestId}`))return {saved:true};
      const nights=lodgingNights(reservation.checkInAt,reservation.checkOutAt);
      const rate=reservation.room.roomType.baseRateMinor;
      const billedMinor=order?.totalMinor??rate*BigInt(nights);
      const remainingMinor=billedMinor-(order?lodgingPaymentStatus([order]).paidMinor:0n);
      if(data.amountNaira>remainingMinor)return {error:"The payment exceeds the remaining lodging balance."};
      const receipt=await recordPaidLodging(tx,{
        reservationId:reservation.id,reference:reservation.reference,propertyId:account.propertyId,outletId:reservation.room.outletId,
        guestId:reservation.guestId,staffId:account.id,nights,lodgers:data.lodgers,nightlyRate:rate,method:data.method,
        installment:{amountMinor:data.amountNaira,billedMinor,remainingMinor,verificationId:data.requestId,
          ...(order?{existingOrder:{id:order.id,reference:order.reference}}:{})},
      });
      await tx.auditLog.create({data:{propertyId:account.propertyId,userId:account.id,module:"Reservations",action:"RECORD_LODGING_PAYMENT",
        status:"Success",entityType:"Reservation",entityId:reservation.id,description:`Recorded lodging payment for ${reservation.reference}`,
        after:{amountMinor:receipt.totalMinor,remainingMinor:receipt.remainingMinor,lodgers:data.lodgers,missingSupplies:receipt.missingSupplies}}});
      return {saved:true,remainingMinor:receipt.remainingMinor,missingSupplies:receipt.missingSupplies};
    },{isolationLevel:"Serializable"});
    return Response.json(result,{status:"error" in result?409:200});
  }catch(error){
    return Response.json({error:"Could not record the payment. Refresh the reservation and try again."},{status:authorizationStatus(error)??409});
  }
}
