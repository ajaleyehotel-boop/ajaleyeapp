import { calendarDate } from "./report-period-filter";
import { businessRangeBounds } from "./date-range";

export const reservationPeriods = [
  { key: "all", label: "All dates" },
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "week", label: "This Week" },
  { key: "month", label: "This Month" },
  { key: "year", label: "This Year" },
] as const;

export type ReservationDateParams = { period?: string; date?: string; from?: string; to?: string; year?: string };

const dayMs = 86_400_000;
const lagosOffsetMs = 3_600_000;

export function reservationDateFilter({ period, date, from, to, year }: ReservationDateParams, now = new Date()) {
  if (period === "custom" || period === "specific-year") {
    const validYear = year && /^\d{4}$/.test(year) && Number(year) >= 1900;
    const start = calendarDate(period === "custom" ? from : validYear ? year + "-01-01" : undefined);
    const end = calendarDate(period === "custom" ? to : validYear ? year + "-12-31" : undefined);
    if (start && end && start <= end) {
      const bounds = businessRangeBounds("custom", start, end, now);
      return { period, date: "", checkInAt: { gte: bounds.start, lt: bounds.end } };
    }
  }
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const day = new Date(`${date}T12:00:00+01:00`);
    if (Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === date) {
      const start = new Date(`${date}T00:00:00+01:00`);
      return { period: "date" as const, date, checkInAt: { gte: start, lt: new Date(start.getTime() + dayMs) } };
    }
  }

  const selected = reservationPeriods.find(item => item.key === period)?.key ?? "all";
  if (selected === "all") return { period: selected, date: "", checkInAt: undefined };

  const { start, end } = businessRangeBounds(selected, undefined, undefined, now);
  if (selected === "week") {
    return { period: selected, date: "", checkInAt: { gte: start, lt: new Date(start.getTime() + 7 * dayMs) } };
  }
  if (selected === "year") {
    const localStart = new Date(start.getTime() + lagosOffsetMs);
    return { period: selected, date: "", checkInAt: { gte: start, lt: new Date(Date.UTC(localStart.getUTCFullYear() + 1, 0, 1) - lagosOffsetMs) } };
  }
  if (selected === "month") {
    const localStart = new Date(start.getTime() + lagosOffsetMs);
    const nextMonth = Date.UTC(localStart.getUTCFullYear(), localStart.getUTCMonth() + 1, 1) - lagosOffsetMs;
    return { period: selected, date: "", checkInAt: { gte: start, lt: new Date(nextMonth) } };
  }
  return { period: selected, date: "", checkInAt: { gte: start, lt: end } };
}
