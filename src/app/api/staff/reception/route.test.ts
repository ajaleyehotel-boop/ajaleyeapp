import { beforeEach,describe,expect,it,vi } from "vitest";
import { stayPin } from "@/lib/room-service-stay-pin";
import { orderDateKey } from "@/lib/staff-order-view";
const m=vi.hoisted(()=>({context:vi.fn(),transaction:vi.fn(),reservation:vi.fn(),activeStays:vi.fn(),guest:vi.fn(),notification:vi.fn(),duplicate:vi.fn(),audit:vi.fn(),verify:vi.fn(),used:vi.fn(),room:vi.fn(),rooms:vi.fn(),roomUpdate:vi.fn(),bookingCreate:vi.fn(),bookingUpdate:vi.fn(),guestCreate:vi.fn(),recordLodging:vi.fn(),issueSupplies:vi.fn(),recordFee:vi.fn(),payment:vi.fn(),paymentUpdate:vi.fn(),paymentUpdateMany:vi.fn(),orderUpdateMany:vi.fn(),debtUpsert:vi.fn(),paymentCreate:vi.fn(),refund:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/staff-access",()=>({getStaffContext:m.context}));
vi.mock("@/lib/prisma",()=>({prisma:{$transaction:m.transaction}}));
vi.mock("@/lib/staff-transaction-actor",()=>({verifiedReceptionActor:m.verify}));
vi.mock("@/lib/lodging-amenities",async importOriginal=>{
 const actual=await importOriginal<typeof import("@/lib/lodging-amenities")>();
 return {...actual,recordPaidLodging:m.recordLodging,recordLodgingReceipt:m.recordFee,issueLodgingAmenities:m.issueSupplies};
});
import { POST } from "./route";
const deposits={method:"CASH",confirmed:"on",rooms:["room-101","room-102"].map(roomId=>({
 roomId,amountNaira:"5000.50",lodgers:1,expectedTotalMinor:2000000,
}))};
const payment={method:"CASH",confirmed:"on",expectedTotalMinor:2000000,lodgers:1};
const reservedBooking={id:"reservation-1",reference:"RES-1",status:"CONFIRMED",version:1,roomId:"room-101",guestId:"guest-1",
 room:{id:"room-101",status:"RESERVED",version:2,outletId:"hotel-outlet",roomType:{baseRateMinor:2000000n}},
 checkInAt:new Date("2026-12-06T13:00:00Z"),checkOutAt:new Date("2026-12-07T11:00:00Z"),orders:[]};
const request=(extra:Record<string,unknown>={})=>new Request("http://localhost/api/staff/reception",{method:"POST",body:JSON.stringify({verificationToken:"signed-staff-proof",deviceId:"device-1",action:"OUTSTANDING",reservationId:"reservation-1",reason:"Awaiting bank transfer",dueDate:"2026-11-10",...extra})});
describe("reception outstanding balance requests",()=>{
 beforeEach(()=>{vi.clearAllMocks();vi.stubEnv("AUTH_SECRET","room-service-pin-test-secret-at-least-32-characters");m.context.mockResolvedValue({user:{id:"pos-1",staffId:"RCP-01",propertyId:"hotel-1"},allowed:["reception"]});m.verify.mockResolvedValue({user:{id:"reception-staff",name:"Reception Staff",role:"STAFF",permissions:["reservation.manage"],outlets:[]},shift:{id:"shift-1"},verificationId:"proof-1"});m.used.mockResolvedValue(null);m.activeStays.mockResolvedValue([]);m.payment.mockResolvedValue(null);m.recordFee.mockResolvedValue({id:"late-order",reference:"LOD-LATE",totalMinor:2000000});m.recordLodging.mockResolvedValue({id:"lodging-order",reference:"LOD-1",units:1,totalMinor:2000000});m.reservation.mockResolvedValue({id:"reservation-1",reference:"RES-1",guestId:"guest-1",orders:[{status:"OPEN",totalMinor:100000,refunds:[],payments:[{method:"CASH",status:"RECORDED",amountMinor:60000,refunds:[]}]}]});m.guest.mockResolvedValue({name:"Test Guest",phone:"08000000000"});m.duplicate.mockResolvedValue(null);m.notification.mockResolvedValue({});m.audit.mockResolvedValue({});m.transaction.mockImplementation(async fn=>fn({$executeRaw:vi.fn(),reservation:{findMany:m.activeStays,findFirst:m.reservation,create:m.bookingCreate,updateMany:m.bookingUpdate},room:{findFirst:m.room,findMany:m.rooms,updateMany:m.roomUpdate},payment:{findFirst:m.payment,create:m.paymentCreate,update:m.paymentUpdate,updateMany:m.paymentUpdateMany},order:{updateMany:m.orderUpdateMany},orderDebt:{upsert:m.debtUpsert},refund:{create:m.refund},guest:{findUnique:m.guest,create:m.guestCreate},notification:{findFirst:m.duplicate,create:m.notification},auditLog:{create:m.audit,findFirst:m.used}}));});
 it("does not allow a POS-only login or preview to modify reception records",async()=>{m.context.mockResolvedValue({allowed:["new"]});expect((await POST(request())).status).toBe(403);expect(m.transaction).not.toHaveBeenCalled()});
 it("uses the actual unpaid amount, not an amount sent by the browser",async()=>{expect((await POST(request({amountMinor:1}))).status).toBe(200);expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({action:"REQUEST_OUTSTANDING_BALANCE",after:expect.objectContaining({amountMinor:40000})})});expect(m.notification).toHaveBeenCalledWith({data:expect.objectContaining({type:"APPROVAL",entityType:"OutstandingBalanceRequest"})})});
 it("requires a contact for debt review",async()=>{m.guest.mockResolvedValue({name:"Test Guest",phone:null});expect((await POST(request())).status).toBe(400);expect(m.notification).not.toHaveBeenCalled()});
 it("does not duplicate a pending management notification",async()=>{m.duplicate.mockResolvedValue({id:"existing-request"});expect((await POST(request())).status).toBe(400);expect(m.notification).not.toHaveBeenCalled()});
 it("does not create a request for a settled bill",async()=>{m.reservation.mockResolvedValue({id:"reservation-1",orders:[]});expect((await POST(request())).status).toBe(400);expect(m.notification).not.toHaveBeenCalled()});
 it("rejects a POS login without individual staff verification",async()=>{expect((await POST(request({verificationToken:undefined}))).status).toBe(403);expect(m.transaction).not.toHaveBeenCalled()});
 it("rejects expired or unauthorized staff proofs",async()=>{m.verify.mockRejectedValue(Error("STAFF_VERIFICATION_REQUIRED"));expect((await POST(request())).status).toBe(403);expect(m.transaction).not.toHaveBeenCalled()});
 it("rejects verification replay before touching a reservation",async()=>{m.used.mockResolvedValue({id:"used-proof"});expect((await POST(request())).status).toBe(400);expect(m.reservation).not.toHaveBeenCalled();expect(m.notification).not.toHaveBeenCalled()});
 it("records the receptionist separately from the POS centre without requiring a shift",async()=>{expect((await POST(request())).status).toBe(200);expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({userId:"reception-staff",after:expect.objectContaining({posAccountId:"pos-1",posTerminal:"RCP-01",verificationId:"proof-1",deviceId:"device-1",shiftId:null})})})});
 it("assigns a pending booking to an available room",async()=>{
  m.reservation.mockResolvedValueOnce({...reservedBooking,status:"PENDING",version:3}).mockResolvedValueOnce(null);
  m.room.mockResolvedValue({id:"room-102"});
  m.bookingUpdate.mockResolvedValue({count:1});
  expect((await POST(request({action:"ASSIGN_ROOM",roomId:"room-102"}))).status).toBe(200);
  expect(m.bookingUpdate).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({status:"PENDING",version:3}),data:expect.objectContaining({roomId:"room-102"})}));
 });
 it("checks a fully paid guest into their reserved room",async()=>{
  m.reservation.mockResolvedValue({...reservedBooking,orders:[{serviceType:"LODGING",status:"COMPLETED",totalMinor:2000000n,payments:[{method:"CASH",status:"RECORDED",amountMinor:2000000n,refunds:[]}]}]});
  m.bookingUpdate.mockResolvedValue({count:1});
  m.roomUpdate.mockResolvedValue({count:1});
  const response=await POST(request({action:"CHECK_IN"}));
  expect(await response.json()).toMatchObject({ok:true,roomServicePin:expect.stringMatching(/^\d{4}$/)});
  expect(response.status).toBe(200);
  expect(m.bookingUpdate).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({status:"CHECKED_IN",roomServicePinNonce:expect.any(String)})}));
  expect(m.roomUpdate).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({status:"RESERVED"}),data:expect.objectContaining({status:"OCCUPIED"})}));
 });
 it("shows the original PIN after staff verification without generating a new one for an extended stay",async()=>{
  const stay={...reservedBooking,status:"CHECKED_IN",actualCheckOutAt:null,roomServicePinNonce:"persistent-nonce",roomServiceStaffId:"reception-staff"};
  m.reservation.mockResolvedValue(stay);
  const initial=await POST(request({action:"SHOW_ROOM_PIN"}));
  expect(await initial.json()).toEqual({reservationId:stay.id,roomServicePin:stayPin(stay)});
  m.reservation.mockResolvedValue({...stay,checkOutAt:new Date("2099-01-15T11:00:00Z")});
  const extended=await POST(request({action:"SHOW_ROOM_PIN"}));
  expect(await extended.json()).toEqual({reservationId:stay.id,roomServicePin:stayPin(stay)});
  expect(m.bookingUpdate).not.toHaveBeenCalled();
 });

 it("repairs a missing PIN only while the guest is checked in",async()=>{
  m.reservation.mockResolvedValue({...reservedBooking,status:"CHECKED_IN",actualCheckOutAt:null,roomServicePinNonce:null});
  m.bookingUpdate.mockResolvedValue({count:1});
  const response=await POST(request({action:"SHOW_ROOM_PIN"}));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({roomServicePin:expect.stringMatching(/^\d{4}$/)});
  expect(m.bookingUpdate).toHaveBeenCalledWith(expect.objectContaining({
   where:expect.objectContaining({status:"CHECKED_IN",actualCheckOutAt:null}),
   data:expect.objectContaining({roomServicePinNonce:expect.any(String)}),
  }));
 });

 it("does not reveal a checked-out guest's PIN",async()=>{
  m.reservation.mockResolvedValue({...reservedBooking,status:"CHECKED_OUT",actualCheckOutAt:new Date(),roomServicePinNonce:"previous"});
  const response=await POST(request({action:"SHOW_ROOM_PIN"}));
  expect(response.status).toBe(400);
  expect(await response.json()).not.toHaveProperty("roomServicePin");
 });
 it("creates and checks in a walk-in under one staff verification",async()=>{
  m.reservation.mockResolvedValue(null);
  m.room.mockResolvedValue({id:"room-101",number:"101",version:2,outletId:"hotel-outlet",roomType:{baseRateMinor:2000000n}});
  m.roomUpdate.mockResolvedValue({count:1});
  m.guestCreate.mockResolvedValue({id:"guest-1"});
  m.bookingCreate.mockResolvedValue(reservedBooking);
  m.bookingUpdate.mockResolvedValue({count:1});
  const response=await POST(request({action:"CREATE",name:"Test Guest",phone:"08000000000",roomId:"room-101",checkIn:orderDateKey(new Date().toISOString()),checkOut:orderDateKey(new Date(Date.now()+86400000).toISOString()),checkInNow:true,payment}));
  expect(response.status).toBe(200);
  expect(m.recordLodging).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({reservationId:"reservation-1",method:"CASH",nightlyRate:2000000n}));
  expect(m.bookingUpdate).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({status:"CHECKED_IN",actualCheckInAt:expect.any(Date)})}));
  expect(m.roomUpdate).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({status:"OCCUPIED"})}));
 });

 it("checks in a walk-in on a part payment",async()=>{
  m.reservation.mockResolvedValue(null);
  m.room.mockResolvedValue({id:"room-101",number:"101",version:2,outletId:"hotel-outlet",roomType:{baseRateMinor:2000000n}});
  m.roomUpdate.mockResolvedValue({count:1});
  m.guestCreate.mockResolvedValue({id:"guest-1"});
  m.bookingCreate.mockResolvedValue(reservedBooking);
  m.bookingUpdate.mockResolvedValue({count:1});
  m.recordLodging.mockResolvedValueOnce({id:"lodging-order",totalMinor:500000,remainingMinor:1500000});
  const response=await POST(request({action:"CREATE",name:"Test Guest",phone:"08000000000",roomId:"room-101",
   checkIn:orderDateKey(new Date().toISOString()),checkOut:orderDateKey(new Date(Date.now()+86400000).toISOString()),
   checkInNow:true,payment:{...payment,amountNaira:"5000"}}));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({remainingMinor:1500000});
  expect(m.recordLodging).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({
   installment:expect.objectContaining({amountMinor:500000n,billedMinor:2000000n}),issueOnPartial:true,
  }));
  expect(m.roomUpdate).toHaveBeenCalledOnce();
 });

 it("requires a payment before reserving a room",async()=>{
  const response=await POST(request({action:"CREATE",name:"Test Guest",phone:"08000000000",roomId:"room-101",
   checkIn:"2026-12-06",checkOut:"2026-12-07",nights:1}));
  expect(response.status).toBe(400);
  expect((await response.json()).error).toMatch(/payment for each room/i);
  expect(m.bookingCreate).not.toHaveBeenCalled();
 });

 it("checks in a reserved guest with a new part payment and returns the remaining balance",async()=>{
  m.reservation.mockResolvedValue(reservedBooking);
  m.bookingUpdate.mockResolvedValue({count:1});
  m.roomUpdate.mockResolvedValue({count:1});
  m.recordLodging.mockResolvedValueOnce({id:"lodging-order",reference:"LOD-1",totalMinor:500000,remainingMinor:1500000});
  const response=await POST(request({action:"PAY_LODGING",...payment,amountNaira:"5000",checkInNow:true}));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({remainingMinor:1500000,roomServicePin:expect.stringMatching(/^\d{4}$/)});
  expect(m.recordLodging).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({
   issueOnPartial:true,installment:expect.objectContaining({amountMinor:500000n,remainingMinor:2000000n}),
  }));
  expect(m.roomUpdate).toHaveBeenCalledOnce();
 });

 it("checks in a booked guest using a deposit already on their bill",async()=>{
  m.reservation.mockResolvedValue({...reservedBooking,orders:[{
   id:"bill",serviceType:"LODGING",idempotencyKey:"lodging-payment:reservation-1",status:"OPEN",totalMinor:2000000n,
   payments:[{method:"CASH",status:"RECORDED",amountMinor:500000n,refunds:[]}],
  }]});
  m.bookingUpdate.mockResolvedValue({count:1});
  m.roomUpdate.mockResolvedValue({count:1});
  m.issueSupplies.mockResolvedValueOnce({units:1,missingSupplies:[]});
  const response=await POST(request({action:"CHECK_IN"}));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({remainingMinor:1500000});
  expect(m.recordLodging).not.toHaveBeenCalled();
  expect(m.issueSupplies).toHaveBeenCalledOnce();
 });

 it("reserves two rooms together under the same guest",async()=>{
  m.reservation.mockResolvedValue(null);
  m.rooms.mockResolvedValue([{...reservedBooking.room,id:"room-101",number:"101"},{...reservedBooking.room,id:"room-102",number:"102"}]);
  m.guestCreate.mockResolvedValue({id:"guest-1"});
  m.bookingCreate.mockResolvedValueOnce({...reservedBooking,id:"reservation-1",reference:"RES-1"}).mockResolvedValueOnce({...reservedBooking,id:"reservation-2",reference:"RES-2"});
  const response=await POST(request({action:"CREATE",name:"Test Guest",phone:"08000000000",roomIds:["room-101","room-102"],checkIn:"2026-12-06",checkOut:"2026-12-07",nights:1,deposits}));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({id:"reservation-1",roomCount:2});
  expect(m.guestCreate).toHaveBeenCalledOnce();
  expect(m.recordLodging).toHaveBeenCalledTimes(2);
  expect(m.recordLodging).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({
   installment:expect.objectContaining({amountMinor:500050n,billedMinor:2000000n}),
  }));
  expect(m.bookingCreate).toHaveBeenNthCalledWith(1,{data:expect.objectContaining({roomId:"room-101",guestId:"guest-1"})});
  expect(m.bookingCreate).toHaveBeenNthCalledWith(2,{data:expect.objectContaining({roomId:"room-102",guestId:"guest-1"})});
 });

 it("saves none of the rooms when one selected room is already booked",async()=>{
  m.reservation.mockResolvedValue({roomId:"room-102"});
  m.rooms.mockResolvedValue([{...reservedBooking.room,id:"room-101",number:"101"},{...reservedBooking.room,id:"room-102",number:"102"}]);
  const response=await POST(request({action:"CREATE",name:"Test Guest",phone:"08000000000",roomIds:["room-101","room-102"],checkIn:"2026-12-06",checkOut:"2026-12-07",nights:1,deposits}));
  expect(response.status).toBe(400);
  expect((await response.json()).error).toMatch(/Room 102.*already reserved/);
  expect(m.bookingCreate).not.toHaveBeenCalled();
 });

 it("records the remaining lodging refund and cancels the reservation after staff confirmation",async()=>{
  const lodging={id:"lodging-order",status:"COMPLETED",serviceType:"LODGING",payments:[
   {id:"payment-1",method:"BANK_TRANSFER",status:"VERIFIED",amountMinor:2000000n,refunds:[{amountMinor:500000n}]},
  ]};
  m.reservation.mockResolvedValueOnce({...reservedBooking,orders:[lodging]}).mockResolvedValueOnce(null);
  m.bookingUpdate.mockResolvedValue({count:1});
  m.roomUpdate.mockResolvedValue({count:1});
  const response=await POST(request({action:"CANCEL",refundReference:"BANK-REFUND-1",expectedRefundMinor:1500000,refundConfirmed:true}));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({refundMinor:1500000});
  expect(m.refund).toHaveBeenCalledWith({data:expect.objectContaining({orderId:"lodging-order",paymentId:"payment-1",amountMinor:1500000n})});
  expect(m.bookingUpdate).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({status:"CANCELLED"})}));
  expect(m.roomUpdate).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({status:"AVAILABLE"})}));
 });

 it("does not cancel a paid reservation until the refund has been confirmed",async()=>{
  m.reservation.mockResolvedValue({...reservedBooking,orders:[{id:"lodging-order",status:"COMPLETED",serviceType:"LODGING",payments:[
   {id:"payment-1",method:"CASH",status:"RECORDED",amountMinor:2000000n,refunds:[]},
  ]}]});
  expect((await POST(request({action:"CANCEL",expectedRefundMinor:2000000}))).status).toBe(400);
  expect(m.bookingUpdate).not.toHaveBeenCalled();
  expect(m.refund).not.toHaveBeenCalled();
 });

 it("requires checkout for an in-house guest instead of cancelling the reservation",async()=>{
  m.reservation.mockResolvedValue({...reservedBooking,status:"CHECKED_IN"});
  expect((await POST(request({action:"CANCEL"}))).status).toBe(400);
  expect(m.bookingUpdate).not.toHaveBeenCalled();
 });

 it("rejects unpaid check-in before changing a booking or room",async()=>{
  m.reservation.mockResolvedValue(reservedBooking);
  const response=await POST(request({action:"CHECK_IN"}));
  expect(response.status).toBe(400);
  expect((await response.json()).error).toMatch(/record a lodging payment/i);
  expect(m.bookingUpdate).not.toHaveBeenCalled();
  expect(m.roomUpdate).not.toHaveBeenCalled();
 });
 it("rejects a walk-in without payment before creating the reservation",async()=>{
  const response=await POST(request({action:"CREATE",name:"Test Guest",phone:"08000000000",roomId:"room-101",checkIn:"2026-12-06",checkOut:"2026-12-07",checkInNow:true}));
  expect(response.status).toBe(400);
  expect(m.bookingCreate).not.toHaveBeenCalled();
 });
 it("records full payment and checks in an existing booking in one action",async()=>{
  m.reservation.mockResolvedValue(reservedBooking);
  m.bookingUpdate.mockResolvedValue({count:1});
  m.roomUpdate.mockResolvedValue({count:1});
  const response=await POST(request({action:"PAY_LODGING",...payment,checkInNow:true}));
  expect(response.status).toBe(200);
  expect(m.recordLodging).toHaveBeenCalledOnce();
  expect(m.bookingUpdate).toHaveBeenCalledOnce();
  expect(m.roomUpdate).toHaveBeenCalledOnce();
 });
 it("accepts a verified transfer for lodging with its bank reference",async()=>{
  m.reservation.mockResolvedValue(reservedBooking);
  const response=await POST(request({action:"PAY_LODGING",...payment,method:"BANK_TRANSFER",transferReference:"bank-202"}));
  expect(response.status).toBe(200);
  expect(m.recordLodging).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({
   method:"BANK_TRANSFER",paymentReference:"BANK-202",
  }));
 });
 it("records a confirmed lodging transfer without a reference",async()=>{
  m.reservation.mockResolvedValue(reservedBooking);
  expect((await POST(request({action:"PAY_LODGING",...payment,method:"BANK_TRANSFER",transferReference:" "}))).status).toBe(200);
  expect(m.payment).not.toHaveBeenCalled();
  expect(m.recordLodging).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({method:"BANK_TRANSFER",paymentReference:undefined}));
 });
 it("records a lodging card payment with an empty terminal reference",async()=>{
  m.reservation.mockResolvedValue(reservedBooking);
  expect((await POST(request({action:"PAY_LODGING",...payment,method:"POS_CARD",cardReference:""}))).status).toBe(200);
  expect(m.recordLodging).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({method:"POS_CARD",paymentReference:undefined}));
  expect(m.payment).not.toHaveBeenCalled();
 });
 it("keeps the room vacant when payment recording fails",async()=>{
  m.reservation.mockResolvedValue(reservedBooking);
  m.recordLodging.mockRejectedValueOnce(Error("Payment could not be recorded."));
  const response=await POST(request({action:"PAY_LODGING",...payment,checkInNow:true}));
  expect(response.status).toBe(400);
  expect(m.bookingUpdate).not.toHaveBeenCalled();
  expect(m.roomUpdate).not.toHaveBeenCalled();
 });

 it("blocks checkout on an unpaid room order and registers approved credit before releasing the room",async()=>{
  m.reservation.mockResolvedValue({...reservedBooking,status:"CHECKED_IN",checkOutAt:new Date(Date.now()+86400000),
   room:{...reservedBooking.room,status:"OCCUPIED"},
   orders:[{id:"purchase-1",status:"OPEN",totalMinor:500000n,refunds:[],
    payments:[{method:"CASH",status:"RECORDED",amountMinor:100000n,refunds:[]}]}],
  });
  expect((await POST(request({action:"CHECK_OUT"}))).status).toBe(400);
  expect(m.bookingUpdate).not.toHaveBeenCalled();
  m.bookingUpdate.mockResolvedValue({count:1});
  m.roomUpdate.mockResolvedValue({count:1});
  const credit={action:"CHECK_OUT_ON_CREDIT",customerName:"test guest",phone:"08000000000",
   reason:"REGULAR",dueDate:orderDateKey(new Date().toISOString()),expectedBalanceMinor:400000};
  expect((await POST(request({...credit,expectedBalanceMinor:300000}))).status).toBe(400);
  expect(m.debtUpsert).not.toHaveBeenCalled();
  expect((await POST(request(credit))).status).toBe(200);
  expect(m.debtUpsert).toHaveBeenCalledWith(expect.objectContaining({
   where:{orderId:"purchase-1"},create:expect.objectContaining({customerName:"Test Guest",phone:"08000000000"}),
  }));
  expect(m.debtUpsert.mock.invocationCallOrder[0]).toBeLessThan(m.bookingUpdate.mock.invocationCallOrder[0]);
  expect(m.paymentCreate).not.toHaveBeenCalled();
 });

 it("records a partial room purchase payment from Reception",async()=>{
  m.reservation.mockResolvedValue({...reservedBooking,status:"CHECKED_IN",
   orders:[{id:"purchase-1",outletId:"hotel-outlet",serviceType:"ROOM_SERVICE",status:"OPEN",
    totalMinor:500000n,refunds:[],payments:[]}],
  });
  expect((await POST(request({action:"PAY_ROOM_CHARGE",orderId:"purchase-1",amountNaira:"1000",
   method:"CASH",confirmed:"on",expectedTotalMinor:500000,
  }))).status).toBe(200);
  expect(m.paymentCreate).toHaveBeenCalledWith({data:expect.objectContaining({
   orderId:"purchase-1",amountMinor:100000n,staffId:"reception-staff",status:"RECORDED",
  })});
 });

 it("requires late payment before releasing an overdue room",async()=>{
  m.reservation.mockResolvedValue({...reservedBooking,status:"CHECKED_IN",checkOutAt:new Date("2020-01-02T12:00:00+01:00"),room:{...reservedBooking.room,status:"OCCUPIED"}});
  const response=await POST(request({action:"CHECK_OUT"}));
  expect(response.status).toBe(400);
  expect((await response.json()).error).toMatch(/late checkout charge/);
  expect(m.roomUpdate).not.toHaveBeenCalled();
  m.bookingUpdate.mockResolvedValue({count:1});
  m.roomUpdate.mockResolvedValue({count:1});
  expect((await POST(request({action:"PAY_LATE_CHECKOUT",...payment}))).status).toBe(200);
  expect(m.recordFee).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({totalMinor:2000000n}));
  expect(m.bookingUpdate).toHaveBeenCalledWith(expect.objectContaining({
   data:expect.objectContaining({status:"CHECKED_OUT",actualCheckOutAt:expect.any(Date)}),
  }));
  expect(m.audit).toHaveBeenCalledWith({data:expect.objectContaining({
   action:"RECORD_LATE_CHECKOUT_PAYMENT",after:expect.objectContaining({lateCheckoutRate:100}),
  })});
  expect(m.roomUpdate).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({status:"AVAILABLE"})}));
 });
 it("only extends an occupied booking after charging full additional nights",async()=>{
  const checkOutAt=new Date(Date.now()+86400000);
  m.reservation.mockResolvedValueOnce({...reservedBooking,status:"CHECKED_IN",checkOutAt,room:{...reservedBooking.room,status:"OCCUPIED"}}).mockResolvedValueOnce(null);
  m.bookingUpdate.mockResolvedValue({count:1});
  expect((await POST(request({action:"EXTEND_STAY",...payment,expectedTotalMinor:4000000,additionalNights:2,expectedCheckoutAt:checkOutAt.toISOString()}))).status).toBe(200);
  expect(m.recordLodging).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({nights:2,extensionFrom:checkOutAt,nightlyRate:2000000n}));
  expect(m.bookingUpdate).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({checkOutAt:expect.any(Date)})}));
 });

});
