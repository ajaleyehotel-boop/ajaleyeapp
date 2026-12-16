export type BusinessRange = "today" | "yesterday" | "week" | "month" | "year" | "custom";

const LAGOS_OFFSET = "+01:00";

function lagosParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { year: Number(value("year")), month: Number(value("month")), day: Number(value("day")) };
}

function lagosMidnight(year: number, month: number, day: number) {
  return new Date(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T00:00:00${LAGOS_OFFSET}`);
}

function addDays(date: Date, days: number) { return new Date(date.getTime() + days * 86_400_000); }

export function businessRangeBounds(range: BusinessRange, from?: Date, to?: Date, now = new Date()) {
  const parts = lagosParts(now); let start = lagosMidnight(parts.year, parts.month, parts.day); let end = addDays(start, 1);
  if (range === "yesterday") { start = addDays(start, -1); end = addDays(end, -1); }
  if (range === "week") { const localWeekday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay(); const mondayOffset = (localWeekday + 6) % 7; start = addDays(start, -mondayOffset); }
  if (range === "month") start = lagosMidnight(parts.year, parts.month, 1);
  if (range === "year") {
    start = lagosMidnight(parts.year, 1, 1);
    const previousStart = lagosMidnight(parts.year - 1, 1, 1);
    const previousEnd = new Date(Math.min(start.getTime(), previousStart.getTime() + end.getTime() - start.getTime()));
    return { start, end, previousStart, previousEnd };
  }
  if (range === "custom" && from && to) { const fromParts = lagosParts(from); const toParts = lagosParts(to); start = lagosMidnight(fromParts.year, fromParts.month, fromParts.day); end = addDays(lagosMidnight(toParts.year, toParts.month, toParts.day), 1); }
  const duration = end.getTime() - start.getTime();
  return { start, end, previousStart: new Date(start.getTime() - duration), previousEnd: start };
}
