export const ADMIN_DUTIES = [
  { id: "ORDER_TAKING", label: "Order Taking", permissions: ["order.create", "order.view_assigned", "order.cancel_request", "variance.explain", "task.execute"] },
  { id: "KITCHEN", label: "Kitchen", permissions: ["kitchen.record_production", "variance.explain", "task.execute"] },
  { id: "RECEPTION", label: "Reception / Rooms", permissions: ["reservation.manage", "order.create", "order.view_assigned", "variance.explain", "task.execute"] },
  { id: "LAUNDRY", label: "Laundry", permissions: ["laundry.manage", "task.execute"] },
  { id: "HALL", label: "Hall Services", permissions: ["hall.manage", "order.create", "task.execute"] },
  { id: "RECEPTION_POS", label: "Reception Transactions", permissions: ["reservation.manage", "order.create", "order.view_assigned", "payment.reception", "variance.explain", "task.execute"] },
  { id: "INDOOR_BAR_POS", label: "Indoor Bar Transactions", permissions: ["order.create", "order.view_assigned", "payment.indoor_bar", "variance.explain", "task.execute"] },
  { id: "LOUNGE_POS", label: "Lounge Transactions", permissions: ["order.create", "order.view_assigned", "payment.lounge", "variance.explain", "task.execute"] },
] as const;

export type AdminDuty = typeof ADMIN_DUTIES[number]["id"];
export function dutyTemplate(duty: string) { return ADMIN_DUTIES.find(item => item.id === duty) ?? null; }
export function terminalForDuty(duty: AdminDuty, staffId: string) {
  if (duty === "RECEPTION_POS") return "RCP-01";
  if (duty === "INDOOR_BAR_POS") return "IBR-01";
  if (duty === "LOUNGE_POS") return "LNG-01";
  if (duty === "KITCHEN") return "KITCHEN-STATION";
  if (duty === "LAUNDRY") return "LAUNDRY-STATION";
  if (duty === "HALL") return "HALL-STATION";
  if (duty === "RECEPTION") return "RECEPTION-DESK";
  return `MOBILE-${staffId.slice(-8).toUpperCase()}`;
}
export function dutyMatchesOutlet(duty: AdminDuty, outletType: string) {
  if (duty === "RECEPTION_POS" || duty === "RECEPTION") return outletType === "HOTEL";
  if (duty === "INDOOR_BAR_POS") return outletType === "BAR";
  if (duty === "LOUNGE_POS") return outletType === "LOUNGE";
  return true;
}
