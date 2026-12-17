import { z } from "zod";
import { businessRangeBounds } from "@/lib/date-range";

export const activityPeriods = {
  today: "Today", yesterday: "Yesterday", week: "This week", lastWeek: "Last week",
  month: "This month", lastMonth: "Last month", year: "This year",
  selectedYear: "Select year", day: "Specific date", custom: "Custom range",
} as const;

export const activityFilter = z.object({
  period: z.enum(activityPeriodsKeys()),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  year: z.number().int().min(1900).max(9998).optional(),
}).refine(({ period, from, to, year }) =>
  period === "day" ? Boolean(from) : period === "custom" ? Boolean(from && to && from <= to)
    : period === "selectedYear" ? Boolean(year) : true);

function activityPeriodsKeys() {
  return Object.keys(activityPeriods) as (keyof typeof activityPeriods)[];
}

export type ActivityFilter = z.infer<typeof activityFilter>;

export function activityBounds(filter: ActivityFilter, now = new Date()) {
  const { period, from, to, year } = filter;
  if (period === "lastWeek") {
    const { start: end } = businessRangeBounds("week", undefined, undefined, now);
    return { start: new Date(end.getTime() - 7 * 86_400_000), end };
  }
  if (period === "lastMonth") {
    const { start: end } = businessRangeBounds("month", undefined, undefined, now);
    const previous = new Date(end.getTime() - 1);
    return { start: businessRangeBounds("month", undefined, undefined, previous).start, end };
  }
  if (period === "selectedYear") return { start: new Date(`${year}-01-01T00:00:00+01:00`), end: new Date(`${year! + 1}-01-01T00:00:00+01:00`) };
  if (period === "custom" || period === "day") return businessRangeBounds("custom", new Date(from!), new Date(period === "day" ? from! : to!), now);
  return businessRangeBounds(period, undefined, undefined, now);
}
