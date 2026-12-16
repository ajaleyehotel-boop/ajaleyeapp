import type {Prisma} from "@prisma/client";
import {describe,expect,it,vi} from "vitest";
import {lateCheckoutBalance,lateCheckoutCharge,lateCheckoutPrefix,lodgingNights,lodgingPaymentStatus,recordPaidLodging,recordedLateCheckout,scheduledCheckout} from "./lodging-amenities";

const payment={
  reservationId:"reservation",reference:"RES-01",propertyId:"property",outletId:"hotel",guestId:"guest",
  staffId:"employee",nights:2,lodgers:3,nightlyRate:2000000n,method:"CASH" as const,
};

function transaction(){
  const db={
    payment:{create:vi.fn()},
    order:{updateMany:vi.fn().mockResolvedValue({count:1}),findUnique:vi.fn().mockResolvedValue(null),create:vi.fn().mockResolvedValue({id:"order",reference:"LOD-01"})},
    stockMovement:{create:vi.fn(),findMany:vi.fn().mockResolvedValue([])},
    notification:{create:vi.fn()},
    inventoryItem:{
      findMany:vi.fn().mockResolvedValue([
        {id:"soap",product:{name:"Guest soap",sku:"LODGING-SOAP"}},
        {id:"roll",product:{name:"Toilet roll",sku:"LODGING-TOILET-ROLL"}},
      ]),
      updateMany:vi.fn().mockResolvedValue({count:1}),
    },
  };
  return {db,tx:db as unknown as Prisma.TransactionClient};
}

describe("paid lodging amenities",()=>{
  it("sets departure to noon after the booked nights and applies late charges at Lagos time",()=>{
    const departure=scheduledCheckout("2026-12-06",2);
    expect(departure.toISOString()).toBe("2026-12-08T11:00:00.000Z");
    const rate=2000000n;
    expect(lateCheckoutCharge(departure,rate,new Date("2026-12-08T14:59:59+01:00"))).toBe(0n);
    expect(lateCheckoutCharge(departure,rate,new Date("2026-12-08T15:00:00+01:00"))).toBe(500000n);
    expect(lateCheckoutCharge(departure,rate,new Date("2026-12-08T18:00:00+01:00"))).toBe(2000000n);
    const prior={serviceType:"LODGING",status:"COMPLETED",idempotencyKey:lateCheckoutPrefix("reservation",departure)+"first",totalMinor:500000n,
      payments:[{method:"CASH",status:"RECORDED",amountMinor:500000n,refunds:[]}]};
    expect(lateCheckoutBalance([prior],"reservation",departure,rate,new Date("2026-12-08T18:00:00+01:00"))).toBe(1500000n);
  });
  it("counts only received lodging funds toward check-in",()=>{
    const receipt={method:"POS_CARD",status:"VERIFIED",amountMinor:2000000n,refunds:[]};
    const lodging={serviceType:"LODGING",status:"COMPLETED",totalMinor:2000000n,payments:[receipt]};
    expect(lodgingPaymentStatus([lodging]).paid).toBe(true);
    expect(lodgingPaymentStatus([{...lodging,serviceType:"ROOM_SERVICE"}]).paid).toBe(false);
    expect(lodgingPaymentStatus([{...lodging,payments:[{...receipt,status:"PENDING"}]}]).paid).toBe(false);
    expect(lodgingPaymentStatus([{...lodging,payments:[{...receipt,refunds:[{amountMinor:500000n}]}]}]).paid).toBe(false);
  });
  it("issues one of each amenity per lodger per night and charges the room rate per night",async()=>{
    const {db,tx}=transaction();
    expect(lodgingNights(new Date("2026-12-05T14:00:00+01:00"),new Date("2026-12-07T12:00:00+01:00"))).toBe(2);
    await expect(recordPaidLodging(tx,payment)).resolves.toMatchObject({units:6,totalMinor:4000000});
    expect(db.inventoryItem.updateMany).toHaveBeenCalledTimes(2);
    expect(db.inventoryItem.updateMany).toHaveBeenCalledWith({
      where:{id:"soap",quantity:{gte:6}},data:{quantity:{decrement:6},version:{increment:1}},
    });
    expect(db.stockMovement.create).toHaveBeenCalledTimes(2);
    expect(db.order.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({
      reservationId:"reservation",serviceType:"LODGING",status:"COMPLETED",totalMinor:4000000n,
      payments:{create:expect.objectContaining({amountMinor:4000000n,status:"RECORDED"})},
    })}));
  });

  it("posts a full bill with only the part payment and issues amenities once on settlement",async()=>{
    const {db,tx}=transaction();
    const first=await recordPaidLodging(tx,{...payment,installment:{
      amountMinor:100025n,billedMinor:4000000n,remainingMinor:4000000n,verificationId:"first",
    }});
    expect(first).toMatchObject({totalMinor:100025,remainingMinor:3899975,units:0});
    expect(db.order.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({
      totalMinor:4000000n,status:"OPEN",payments:{create:expect.objectContaining({amountMinor:100025n})},
    })}));
    expect(db.inventoryItem.updateMany).not.toHaveBeenCalled();
    db.order.findUnique.mockResolvedValue({id:first.id});
    const last=await recordPaidLodging(tx,{...payment,installment:{
      amountMinor:3899975n,billedMinor:4000000n,remainingMinor:3899975n,verificationId:"last",
      existingOrder:{id:first.id,reference:first.reference},
    }});
    expect(last).toMatchObject({remainingMinor:0,units:6});
    expect(db.order.create).toHaveBeenCalledOnce();
    expect(db.payment.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({
      orderId:first.id,amountMinor:3899975n,
    })}));
    expect(db.inventoryItem.updateMany).toHaveBeenCalledTimes(2);
  });

  it("issues supplies at a part-paid check-in without deducting them again on settlement",async()=>{
    const {db,tx}=transaction();
    await recordPaidLodging(tx,{...payment,issueOnPartial:true,installment:{
      amountMinor:1000000n,billedMinor:4000000n,remainingMinor:4000000n,verificationId:"arrival",
    }});
    expect(db.inventoryItem.updateMany).toHaveBeenCalledTimes(2);
    db.order.findUnique.mockResolvedValue({id:"order"});
    db.stockMovement.findMany.mockResolvedValue(["LODGING-SOAP","LODGING-TOILET-ROLL"].map(sku=>({
      idempotencyKey:`lodging-payment:reservation:${sku}`,
    })));
    await recordPaidLodging(tx,{...payment,installment:{
      amountMinor:3000000n,billedMinor:4000000n,remainingMinor:3000000n,verificationId:"balance",
      existingOrder:{id:"order",reference:"LOD-01"},
    }});
    expect(db.inventoryItem.updateMany).toHaveBeenCalledTimes(2);
  });

  it("rejects a second payment before issuing any stock",async()=>{
    const {db,tx}=transaction();
    db.order.findUnique.mockResolvedValue({id:"order"});
    await expect(recordPaidLodging(tx,payment)).rejects.toThrow("already been recorded");
    expect(db.inventoryItem.updateMany).not.toHaveBeenCalled();
  });

  it("records payment and flags unissued supplies when the store is short",async()=>{
    const {db,tx}=transaction();
    db.inventoryItem.updateMany.mockResolvedValueOnce({count:1}).mockResolvedValueOnce({count:0});
    await expect(recordPaidLodging(tx,payment)).resolves.toMatchObject({missingSupplies:["Toilet roll"]});
    expect(db.order.create).toHaveBeenCalledOnce();
    expect(db.stockMovement.create).toHaveBeenCalledOnce();
    expect(db.notification.create).toHaveBeenCalledOnce();
  });
});

it("shows the applied rate and saved overstay charge from the actual checkout",()=>{
  const scheduled=new Date("2026-12-08T12:00:00+01:00");
  const order={serviceType:"LODGING",status:"OPEN",idempotencyKey:lateCheckoutPrefix("reservation",scheduled)+"credit",
    totalMinor:500000n,refunds:[],payments:[{method:"CASH",status:"RECORDED",amountMinor:200000n,refunds:[]}]};
  expect(recordedLateCheckout([order],"reservation",scheduled,new Date("2026-12-08T16:00:00+01:00"))).toEqual({
    rate:25,chargedMinor:500000,balanceMinor:300000,
  });
  expect(recordedLateCheckout([order],"reservation",scheduled,null)?.rate).toBeNull();
});
