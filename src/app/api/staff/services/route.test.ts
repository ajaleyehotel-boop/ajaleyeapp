import {beforeEach,describe,expect,it,vi} from "vitest";
const m=vi.hoisted(()=>({context:vi.fn(),actor:vi.fn(),tx:vi.fn(),used:vi.fn(),pendingCancellation:vi.fn(),order:vi.fn(),orderUpdate:vi.fn(),payment:vi.fn(),reference:vi.fn(),audit:vi.fn(),laundry:vi.fn(),updateLaundry:vi.fn(),rate:vi.fn(),createLaundry:vi.fn(),laundryEvent:vi.fn(),hall:vi.fn(),createHall:vi.fn(),hallEvent:vi.fn(),notification:vi.fn(),debt:vi.fn()}));
vi.mock("@/lib/staff-access",()=>({getStaffContext:m.context}));vi.mock("@/lib/staff-service-actor",()=>({serviceActor:m.actor}));vi.mock("@/lib/prisma",()=>({prisma:{$transaction:m.tx}}));
import {POST} from "./route";
const request=(extra:Record<string,unknown>={})=>new Request("http://localhost/api/staff/services",{method:"POST",body:JSON.stringify({purpose:"PAYMENT",action:"PAY",verificationToken:"proof",deviceId:"device",id:"order-1",amount:1000000,tendered:2000000,...extra})});
describe("safe service payment processing",()=>{
 beforeEach(()=>{vi.clearAllMocks();m.context.mockResolvedValue({user:{id:"pos-1",staffId:"RCP-01",propertyId:"hotel"},allowed:["pos","laundry","hall"]});m.actor.mockResolvedValue({user:{id:"cashier-1",name:"Cashier",outlets:[{outletId:"reception"}]},shift:null,verificationId:"single-use",attribution:{posAccountId:"pos-1",verificationId:"single-use",shiftId:null}});m.used.mockResolvedValue(null);m.pendingCancellation.mockResolvedValue(null);m.order.mockResolvedValue({id:"order-1",reference:"ORD-1",outletId:"reception",totalMinor:2800000n,refunds:[],staffId:"cashier-1",staff:{name:"Original Staff"},payments:[{method:"CASH",status:"RECORDED",amountMinor:1800000n,refunds:[]},{method:"BANK_TRANSFER",status:"PENDING",amountMinor:1000000n,refunds:[]}]});m.reference.mockResolvedValue(null);m.payment.mockResolvedValue({reference:"RECEIPT-1",createdAt:new Date()});m.rate.mockResolvedValue({id:"rate-1",itemName:"Shirt",service:"WASHING",unitPriceMinor:150000n});m.createLaundry.mockResolvedValue({id:"laundry-1",reference:"LND-1"});m.hall.mockResolvedValue({id:"hall-1",rentalRateMinor:50000000n});m.createHall.mockResolvedValue({id:"booking-1",reference:"EV-1"});m.audit.mockResolvedValue({});m.tx.mockImplementation(async fn=>fn({$executeRaw:vi.fn(),auditLog:{findFirst:({where}: {where:{OR?:unknown}})=>where.OR?m.pendingCancellation():m.used(),create:m.audit},order:{findFirst:m.order,update:m.orderUpdate},payment:{create:m.payment,findFirst:m.reference},orderDebt:{upsert:m.debt},laundryServiceRate:{findFirst:m.rate},laundryOrder:{findFirst:m.laundry,create:m.createLaundry,update:m.updateLaundry},laundryEvent:{create:m.laundryEvent,findFirst:vi.fn()},hall:{findFirst:m.hall},hallBooking:{findFirst:vi.fn(),create:m.createHall},hallBookingEvent:{create:m.hallEvent},notification:{create:m.notification}}));});
 it("rejects anonymous requests",async()=>{m.context.mockResolvedValue(null);expect((await POST(request())).status).toBe(403);expect(m.tx).not.toHaveBeenCalled()});
 it("rejects an unauthorized cashier before entering a transaction",async()=>{m.actor.mockRejectedValue(Error("Wrong terminal"));expect((await POST(request())).status).toBe(403);expect(m.payment).not.toHaveBeenCalled()});
 it("rejects reused transaction verification",async()=>{m.used.mockResolvedValue({id:"old"});expect((await POST(request())).status).toBe(400);expect(m.payment).not.toHaveBeenCalled()});
 it("holds payment for a pending cancellation and charges only the revised amount after approval",async()=>{
  m.pendingCancellation.mockResolvedValueOnce({id:"request"});
  expect(await (await POST(request())).json()).toEqual({error:"Payment is on hold while cancellation is under review."});
  expect(m.payment).not.toHaveBeenCalled();
  const revised={...await m.order(), totalMinor:2300000n};
  m.order.mockResolvedValue(revised);
  expect((await POST(request())).status).toBe(400);
  expect(await (await POST(request({amount:500000}))).json()).toMatchObject({receipt:{previousBalance:500000, balance:0}});
 });
 it("rejects payments greater than the real balance",async()=>{expect((await POST(request({amount:1000001}))).status).toBe(400);expect(m.payment).not.toHaveBeenCalled()});
 it("rejects payment by a different staff member",async()=>{m.order.mockResolvedValue({id:"order-1",staffId:"another-staff"});expect((await POST(request())).status).toBe(400);expect(m.payment).not.toHaveBeenCalled()});
 it("rejects payment outside the verified employee's outlet assignment",async()=>{m.order.mockResolvedValue({id:"order-1",outletId:"other",staffId:"cashier-1"});expect((await POST(request())).status).toBe(400);expect(m.payment).not.toHaveBeenCalled()});
 it("records the amount paid and saves the unpaid balance under the customer",async()=>{
  const response=await POST(request({amount:500000,customerName:"Test Customer",phone:"08000000000"}));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({receipt:{amount:500000,balance:500000}});
  expect(m.debt).toHaveBeenCalledWith(expect.objectContaining({create:expect.objectContaining({orderId:"order-1",customerName:"Test Customer"})}));
 });
 it("requires debtor details for a new partial payment",async()=>{
  expect((await POST(request({amount:500000}))).status).toBe(400);
  expect(m.payment).not.toHaveBeenCalled();
 });
 it("rejects insufficient tendered cash",async()=>{expect((await POST(request({tendered:999999}))).status).toBe(400);expect(m.payment).not.toHaveBeenCalled()});
 it("requires terminal approval and records POS card without marking bank settlement",async()=>{
  expect((await POST(request({method:"POS_CARD",terminalReference:"AB-1234"}))).status).toBe(400);
  expect(m.payment).not.toHaveBeenCalled();
  m.used.mockResolvedValueOnce(null).mockResolvedValueOnce({id:"served"});
  const response=await POST(request({method:"POS_CARD",terminalReference:"ab-1234",confirmed:true}));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({orderCompleted:true,receipt:{method:"POS_CARD",balance:0,change:0}});
  expect(m.payment).toHaveBeenCalledWith({data:expect.objectContaining({method:"POS_CARD",status:"VERIFIED",terminalReference:"AB-1234"})});
  expect(m.orderUpdate).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({status:"COMPLETED"})}));
 });
 it.each([undefined," "])("accepts approved card payment with an optional reference of %s",async terminalReference=>{
  const response=await POST(request({method:"POS_CARD",confirmed:true,terminalReference}));
  expect(response.status).toBe(200);
  expect(m.payment).toHaveBeenCalledWith({data:expect.objectContaining({method:"POS_CARD",status:"VERIFIED",terminalReference:undefined})});
 });
 it("requires bank credit confirmation before recording a transfer",async()=>{
  expect((await POST(request({method:"BANK_TRANSFER"}))).status).toBe(400);
  expect((await POST(request({method:"BANK_TRANSFER",transferReference:"BANK-101"}))).status).toBe(400);
  expect(m.payment).not.toHaveBeenCalled();
 });
 it("records a confirmed bank transfer against the outstanding order balance",async()=>{
  const order=await m.order();
  m.order.mockResolvedValue({...order,payments:order.payments.filter((payment:{status:string})=>payment.status!=="PENDING")});
  const response=await POST(request({method:"BANK_TRANSFER",transferReference:"bank-101",confirmed:true}));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({orderCompleted:false,receipt:{method:"BANK_TRANSFER",balance:0}});
  expect(m.payment).toHaveBeenCalledWith({data:expect.objectContaining({method:"BANK_TRANSFER",terminalReference:"BANK-101",status:"VERIFIED"})});
 });
 it("accepts a confirmed transfer with a blank reference",async()=>{
  const order=await m.order();
  m.order.mockResolvedValue({...order,totalMinor:1000000n,payments:[]});
  const response=await POST(request({method:"BANK_TRANSFER",transferReference:" ",confirmed:true}));
  expect(response.status).toBe(200);
  expect(m.reference).not.toHaveBeenCalled();
  expect(m.payment).toHaveBeenCalledWith({data:expect.objectContaining({
   method:"BANK_TRANSFER",status:"VERIFIED",terminalReference:undefined,
  })});
 });
 it("keeps an unserved order open after either partial or full payment",async()=>{
  const partial=await POST(request({amount:500000,customerName:"Test Customer",phone:"08000000000"}));
  expect(await partial.json()).toMatchObject({orderCompleted:false,receipt:{balance:500000}});
  expect(m.orderUpdate).not.toHaveBeenCalled();
  const paid=await POST(request());
  expect(await paid.json()).toMatchObject({orderCompleted:false,receipt:{balance:0}});
  expect(m.orderUpdate).not.toHaveBeenCalled();
 });
 it("records debtor details with no email without creating a payment or closing the order",async()=>{
  const response=await POST(request({action:"MARK_UNPAID",customerName:"Test Customer",phone:"08000000000"}));
  expect(response.status).toBe(200);
  expect(m.debt).toHaveBeenCalledWith(expect.objectContaining({where:{orderId:"order-1"},create:expect.objectContaining({customerName:"Test Customer",email:null})}));
  expect(m.payment).not.toHaveBeenCalled();
  expect(m.orderUpdate).not.toHaveBeenCalled();
  expect(JSON.stringify(m.audit.mock.calls)).not.toContain("08000000000");
 });
 it("calculates cash change without a shift and keeps original staff separate",async()=>{const response=await POST(request());expect(response.status).toBe(200);const data=await response.json();expect(data.receipt).toMatchObject({originalStaff:"Original Staff",cashier:"Cashier",shift:null,amount:1000000,previousBalance:1000000,balance:0,change:1000000});expect(m.payment).toHaveBeenCalledWith({data:expect.objectContaining({staffId:"cashier-1",shiftId:null,outletId:"reception",method:"CASH",amountMinor:1000000,idempotencyKey:"single-use"})})});
 it("records Laundry intake with a one-action proof and no shift",async()=>{const response=await POST(request({purpose:"LAUNDRY",action:"CREATE",rateId:"rate-1",quantity:2,guest:"Room 101",due:"2026-12-03T12:00:00.000Z"}));expect(response.status).toBe(200);expect(m.actor).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({purpose:"LAUNDRY"}),"LAUNDRY");expect(m.laundryEvent).toHaveBeenCalledWith({data:expect.objectContaining({actorId:"cashier-1",verificationRef:"single-use",idempotencyKey:"single-use"})})});
 it("rejects hall service requests from staff stations",async()=>{expect((await POST(request({purpose:"HALL",action:"CREATE"}))).status).toBe(400);expect(m.actor).not.toHaveBeenCalled();expect(m.createHall).not.toHaveBeenCalled()});
 it("records payment from an authenticated Indoor Bar station without filtering by a separate payment point",async()=>{
  m.context.mockResolvedValue({user:{id:"pos-1",staffId:"IBR-01",propertyId:"hotel"},allowed:["pos"]});
  expect((await POST(request())).status).toBe(200);
  expect(m.order.mock.calls[0][0].where).not.toHaveProperty("intendedPaymentPoint");
  expect(m.payment).toHaveBeenCalledTimes(1);
 });
 it("does not release unpaid laundry by changing its stage",async()=>{m.laundry.mockResolvedValue({id:"laundry-1",reference:"LND-1",status:"READY",service:"WASH_AND_IRON",paymentStatus:"UNPAID"});expect((await POST(request({purpose:"LAUNDRY",action:"STAGE",id:"laundry-1"}))).status).toBe(400);expect(m.updateLaundry).not.toHaveBeenCalled()});
});
