import type { BusinessRange } from "./date-range";

export const salesPeriods = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "week", label: "This Week" },
  { key: "month", label: "This Month" },
  { key: "year", label: "This Year" },
] as const;

export function salesPeriod(value: unknown) {
  return salesPeriods.find(period => period.key === value) ?? salesPeriods[0];
}
const labels = {
  hour: new Intl.DateTimeFormat("en-GB", { hour:"2-digit", minute:"2-digit",timeZone:"Africa/Lagos" }),
  day: new Intl.DateTimeFormat("en-GB", {year:"numeric", day:"2-digit",month:"2-digit",timeZone:"Africa/Lagos" }),
  month: new Intl.DateTimeFormat("en-GB", { month:"short",timeZone:"Africa/Lagos" }),
};

export function salesTrendBucket(date: Date, range: BusinessRange) {
  if (range==="year") return labels.month.format(date);
  if (range==="today"||range==="yesterday") return labels.hour.format(Math.floor(date.getTime()/3_600_000)*3_600_000);
  return labels.day.format(date);
}
