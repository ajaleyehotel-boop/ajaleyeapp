export const ADMIN_DUTIES = [
  { id: "ORDER_TAKING", label: "Order Taking", permissions: ["order.create", "order.view_assigned", "order.cancel_request", "variance.explain", "task.execute"] },
  { id: "KITCHEN", label: "Kitchen", permissions: ["kitchen.record_production", "variance.explain", "task.execute"] },
  { id: "RECEPTION", label: "Reception / Rooms", permissions: ["reservation.manage", "order.create", "order.view_assigned", "variance.explain", "task.execute"] },
  { id: "ROOM_SERVICE", label: "Room Service", permissions: ["order.create", "order.view_assigned", "order.cancel_request", "variance.explain", "task.execute"] },
  { id: "LAUNDRY", label: "Laundry", permissions: ["laundry.manage", "task.execute"] },
  { id: "HALL", label: "Hall Services", permissions: ["hall.manage", "order.create", "task.execute"] },
  { id: "RECEPTION_POS", label: "Reception Transactions", permissions: ["reservation.manage", "order.create", "order.view_assigned", "payment.reception", "variance.explain", "task.execute"] },
  { id: "INDOOR_BAR_POS", label: "Bar Services Transactions", permissions: ["order.create", "order.view_assigned", "payment.indoor_bar", "variance.explain", "task.execute"] },
  { id: "LOUNGE_POS", label: "Bar Services Transactions (existing station)", permissions: ["order.create", "order.view_assigned", "payment.lounge", "variance.explain", "task.execute"] },
] as const;

export type AdminDuty = typeof ADMIN_DUTIES[number]["id"];
export function dutyTemplate(duty: string) { return ADMIN_DUTIES.find(item => item.id === duty) ?? null; }
function nameWords(name: string) {
  const latin = name.normalize("NFKD").replace(/\p{M}/gu, "")
    .replace(/[Łł]/g, "L").replace(/[Ææ]/g, "AE").replace(/[Øø]/g, "O")
    .replace(/[Œœ]/g, "OE").replace(/[ĐđÐð]/g, "D").replace(/[Þþ]/g, "TH");
  return latin.toUpperCase().match(/[A-Z]+/g) ?? [];
}
export function staffIdBaseFromName(name: string) {
  const words = nameWords(name);
  if (!words.length) return "";
  const first = words[0] ?? "", last = words.at(-1) ?? first;
  if (words.length === 1) return first.slice(0, 5);
  return `${first.slice(0, 3)}${last.slice(0, 2)}`.slice(0, 5);
}
export function staffIdCandidatesFromName(name: string) {
  const words = nameWords(name), first = words[0] ?? "", last = words.at(-1) ?? first;
  if (!first || words.join("").length < 2) return [];
  const values: string[] = [];
  const add = (value: string) => { const candidate = value.slice(0, 5); if (candidate.length >= 2 && !values.includes(candidate)) values.push(candidate); };
  if (words.length === 1) add(first);
  else {
    for (const [firstCount, lastCount] of [[3, 2], [2, 3], [1, 4], [4, 1]] as const) add(`${first.slice(0, firstCount)}${last.slice(0, lastCount)}`);
    add(words.map(word => word[0] ?? "").join(""));
  }
  add(words.join(""));
  add(last);
  const joined = words.join("");
  for (let start = 1; start < joined.length - 1 && values.length < 30; start += 1) add(joined.slice(start, start + 5));
  return values;
}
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
  if (duty === "RECEPTION_POS" || duty === "RECEPTION" || duty === "ROOM_SERVICE" || duty === "LAUNDRY") return outletType === "HOTEL";
  if (duty === "KITCHEN") return outletType === "RESTAURANT";
  if (duty === "HALL") return outletType === "HOTEL" || outletType === "RESTAURANT";
  if (duty === "INDOOR_BAR_POS" || duty === "LOUNGE_POS") return ["BAR","LOUNGE"].includes(outletType);
  return true;
}
