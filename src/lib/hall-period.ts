import { businessRangeBounds } from "./date-range";

export const hallPeriods = {
  all: "All time",
  yesterday: "Yesterday",
  today: "Today",
  lastWeek: "Last week",
  week: "This week",
  month: "This month",
  lastMonth: "Last month",
  year: "This year",
  custom: "Calendar date or range",
} as const;
export type HallPeriod = keyof typeof hallPeriods;

export function hallPeriodBounds(period: HallPeriod, from: string, to: string, now: Date) {
  if (period === "all") return undefined;
  if (period === "lastWeek") {
    const { start: end } = businessRangeBounds("week", undefined, undefined, now);
    return { start: new Date(end.getTime() - 7 * 86_400_000), end };
  }
  if (period === "lastMonth") {
    const { start: end } = businessRangeBounds("month", undefined, undefined, now);
    const { start } = businessRangeBounds("month", undefined, undefined, new Date(end.getTime() - 1));
    return { start, end };
  }
  if (period === "custom") {
    const start = new Date(`${from}T00:00:00+01:00`);
    const end = new Date(`${to || from}T00:00:00+01:00`);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start > end) return null;
    return businessRangeBounds(period, start, end, now);
  }
  return businessRangeBounds(period, undefined, undefined, now);
}

export function inHallPeriod(timestamp: string, bounds: ReturnType<typeof hallPeriodBounds>) {
  if (bounds === undefined) return true;
  const value = Date.parse(timestamp);
  return bounds !== null && value >= bounds.start.getTime() && value < bounds.end.getTime();
}
