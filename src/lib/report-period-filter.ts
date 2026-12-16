import { salesPeriod } from "@/lib/sales-periods";

export function calendarDate(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : undefined;
}

export type ReportPeriodParams = { range?: string; from?: string; to?: string; year?: string };

export function reportPeriodFilter(params: ReportPeriodParams) {
  const currentYear = Number(new Intl.DateTimeFormat("en-GB", { year: "numeric", timeZone: "Africa/Lagos" }).format(new Date()));
  const year = params.range === "specific-year" && /^\d{4}$/.test(params.year ?? "") ? Number(params.year) : 0;
  const validYear = year >= 1900 && year <= currentYear;
  const from = params.range === "custom" ? calendarDate(params.from) : validYear ? calendarDate(year + "-01-01") : undefined;
  const to = params.range === "custom" ? calendarDate(params.to) : validYear ? calendarDate(year + "-12-31") : undefined;
  const custom = from && to && from <= to;
  const range = custom ? "custom" as const : salesPeriod(params.range).key;
  const period = validYear ? "specific-year" : range;
  const filter = new URLSearchParams({ range: period });
  if (validYear) filter.set("year", String(year));
  else if (custom && params.from && params.to) {
    filter.set("from", params.from);
    filter.set("to", params.to);
  }
  return { currentYear, range, period, filter, from: custom ? from : undefined, to: custom ? to : undefined };
}
