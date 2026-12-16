export const carWashResources = ["FUEL", "LIQUID_WASH", "ENGINE_OIL"] as const;
export const carWashStages = ["QUEUED", "WASHING", "READY", "COLLECTED"] as const;
export const carWashPeriods = { today: "Today", yesterday: "Yesterday", week: "This week", month: "This month", year: "This year", all: "All time" } as const;
export type CarWashPortal = "owner" | "manager" | "staff";
export type CarWashPeriod = keyof typeof carWashPeriods;
export const carWashServiceType = "CAR_WASH";

export function nextWashStage(stage: typeof carWashStages[number]) {
  return carWashStages[carWashStages.indexOf(stage) + 1] ?? null;
}

export function washCanClose(stage: typeof carWashStages[number], balance: bigint, hasDebt: boolean) {
  return stage === "COLLECTED" && (balance === 0n || hasDebt);
}
