// @vitest-environment jsdom
import { fireEvent,render,screen,within } from "@testing-library/react";
import { expect,it,vi } from "vitest";
import type { ReceptionData } from "@/lib/staff-redesign";
import { StaffReceptionRedesign } from "./StaffReceptionRedesign";

vi.mock("next/navigation",()=>({useRouter:()=>({refresh:vi.fn()})}));
vi.mock("@/components/StaffServiceVerification",()=>({StaffServiceVerification:()=>null}));

it("offers reservation, check-in and check-out together at the top of Reception",()=>{
  const now=Date.now();
  const base:ReceptionData["reservations"][number]={
    room:"101",guest:"Arrival Guest",id:"arrival",reference:"RES-ARRIVAL",roomId:"room-101",status:"CONFIRMED",
    checkIn:new Date(now-86_400_000).toISOString(),checkOut:new Date(now+86_400_000).toISOString(),
    lodgingPaid:true,lodgingPaidMinor:2000000,lodgingBilledMinor:2000000,lodgingNights:1,nightlyRateMinor:2000000,
    email:null,checkoutBalanceMinor:0,roomCharges:[],refundPayments:[],lodgingReceipts:[],billItems:[],lateCheckoutMinor:0,actualCheckOut:null,lateCheckoutCharge:null,lateCheckoutRate:0,
    phone:null,roomType:"Executive",chargesMinor:2000000,paidMinor:2000000,lodgingRecorded:true,
    lodgingRefundedMinor:0,arriving:true,departing:false,
  };
  const data:ReceptionData={
    reservations:[base,{...base,room:"102",roomId:"room-102",guest:"In House Guest",id:"in-house",status:"CHECKED_IN"}],
    rooms:[
      {id:"room-103",number:"103",displayName:null,type:"Standard",status:"AVAILABLE",rateMinor:1000000},
      {id:"room-101",number:"101",displayName:null,type:"Executive",status:"RESERVED",rateMinor:2000000},
      {id:"room-102",number:"102",displayName:null,type:"Executive",status:"OCCUPIED",rateMinor:2000000},
    ],
  };
  render(<StaffReceptionRedesign data={data}/>);
  const actions=within(screen.getByRole("region",{name:"Reception actions"}));
  fireEvent.click(actions.getByRole("button",{name:"Make Reservation"}));
  expect(screen.getByRole("dialog",{name:"Reserve Rooms"})).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Close dialog"}));

  fireEvent.click(actions.getByRole("button",{name:"Check In"}));
  const walkIn=within(screen.getByRole("dialog",{name:"Check In a New Guest"}));
  expect(walkIn.getByLabelText("Full Name")).toBeTruthy();
  expect(walkIn.getByLabelText("Contact Number")).toBeTruthy();
  expect(walkIn.queryByRole("searchbox")).toBeNull();
  fireEvent.change(walkIn.getByLabelText("Available room"),{target:{value:"room-103"}});
  expect(walkIn.getByLabelText("Payment method")).toBeTruthy();
  expect(walkIn.getByLabelText(/Amount received/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Close dialog"}));
  fireEvent.click(actions.getByRole("button",{name:"Check In a Reservation"}));
  const arrivals=within(screen.getByRole("dialog",{name:"Check In a Reservation"}));
  expect(arrivals.getByRole("button",{name:/Arrival Guest/})).toBeTruthy();
  expect(arrivals.queryByRole("button",{name:/In House Guest/})).toBeNull();
  fireEvent.click(arrivals.getByRole("button",{name:/Arrival Guest/}));
  expect(screen.getByRole("dialog",{name:"Verify booking action"})).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Close verification"}));

  fireEvent.click(actions.getByRole("button",{name:"Check Out"}));
  const guests=within(screen.getByRole("dialog",{name:"Check Out"}));
  expect(guests.queryByRole("button",{name:/Arrival Guest/})).toBeNull();
  fireEvent.click(guests.getByRole("button",{name:/In House Guest/}));
  expect(screen.getByRole("dialog",{name:"Verify booking action"})).toBeTruthy();
});
