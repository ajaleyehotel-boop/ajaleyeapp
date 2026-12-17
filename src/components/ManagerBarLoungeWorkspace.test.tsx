// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ManagerBarLoungeWorkspace } from "./ManagerBarLoungeWorkspace";
import type { ServiceOrder } from "@/lib/manager-bar-lounge";

it("shows legacy preparing drinks as not served and excludes a cancelled tab", () => {
  const order: ServiceOrder = {
    id:"active", reference:"ORD-ACTIVE", status:"PREPARING", outletType:"BAR", location:"Bar Services",
    staff:"Server", staffCode:"STF", createdAt:"2026-12-18T00:00:00Z", minutesOpen:1,
    intendedPaymentPoint:"Bar Services POS", history:[],
    items:[{ id:"drink", name:"Juice", quantity:1, destination:"INDOOR_BAR", served:false, prepared:0, cook:null }],
  };
  render(<ManagerBarLoungeWorkspace data={{
    connected:true, tables:[], stock:[],
    orders:[order,{...order,id:"cancelled",reference:"ORD-CANCELLED",status:"CANCELLED"}],
  }}/>);
  expect(screen.getAllByText("Drinks not served").length).toBeGreaterThan(0);
  expect(screen.queryByText("Preparing", { exact: false })).toBeNull();
  expect(screen.queryByText("ORD-CANCELLED")).toBeNull();
});
