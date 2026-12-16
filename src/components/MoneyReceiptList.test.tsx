// @vitest-environment jsdom
import {fireEvent,render,screen,within} from "@testing-library/react";
import {expect,it,vi} from "vitest";
import {MoneyReceiptList} from "./MoneyReceiptList";

vi.mock("@/components/MoneyControls",()=>({VerifyPaymentButton:()=>null}));

it("shows five receipts per page and supports buttons and horizontal swipes",()=>{
  const receipts=Array.from({length:11},(_,index)=>({
    id:String(index),time:"2026-12-05T11:00:00Z",outlet:"Lounge",method:"CASH",reference:`RCP-${index+1}`,
    amountMinor:500000,status:"RECORDED",staff:"Operator",customer:"Walk-in",
  }));
  render(<MoneyReceiptList receipts={receipts} title="Cash in Till" connected/>);
  const section=screen.getByRole("region",{name:"Cash in Till"});
  const references=()=>within(section).getAllByText(/^RCP-/).map(node=>node.textContent);
  expect(references()).toEqual(["RCP-1","RCP-2","RCP-3","RCP-4","RCP-5"]);
  fireEvent.click(within(section).getByRole("button",{name:"Next"}));
  expect(references()).toEqual(["RCP-6","RCP-7","RCP-8","RCP-9","RCP-10"]);
  fireEvent.touchStart(section,{touches:[{clientX:250,clientY:50}]});
  fireEvent.touchEnd(section,{changedTouches:[{clientX:80,clientY:55}]});
  expect(references()).toEqual(["RCP-11"]);
  fireEvent.touchStart(section,{touches:[{clientX:80,clientY:55}]});
  fireEvent.touchEnd(section,{changedTouches:[{clientX:250,clientY:50}]});
  expect(references()[0]).toBe("RCP-6");
  fireEvent.click(within(section).getByRole("button",{name:"Previous"}));
  expect(references()[0]).toBe("RCP-1");
});
