const LAGOS_OFFSET_MS = 60 * 60 * 1000;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

export type LagosHallDateParts = {
  year: number;
  month: number;
  day: number;
  weekday: number;
  hour: number;
  minute: number;
};

export function lagosHallDateParts(value: string | number): LagosHallDateParts {
  const timestamp = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(timestamp)) throw new Error("INVALID_HALL_DATE");
  const lagos = new Date(timestamp + LAGOS_OFFSET_MS);
  return {
    year: lagos.getUTCFullYear(),
    month: lagos.getUTCMonth(),
    day: lagos.getUTCDate(),
    weekday: lagos.getUTCDay(),
    hour: lagos.getUTCHours(),
    minute: lagos.getUTCMinutes(),
  };
}

const pad = (value: number) => String(value).padStart(2, "0");

export function formatLagosHallDate(value: string) {
  const parts = lagosHallDateParts(value);
  return `${WEEKDAYS[parts.weekday]}, ${pad(parts.day)} ${SHORT_MONTHS[parts.month]} ${parts.year}`;
}

export function formatLagosHallTime(value: string) {
  const parts = lagosHallDateParts(value);
  return `${pad(parts.hour)}:${pad(parts.minute)}`;
}

export function lagosHallCalendar(value: string | number) {
  const parts = lagosHallDateParts(value);
  return {
    ...parts,
    days: new Date(Date.UTC(parts.year, parts.month + 1, 0)).getUTCDate(),
    leading: new Date(Date.UTC(parts.year, parts.month, 1)).getUTCDay(),
    label: `${LONG_MONTHS[parts.month]} ${parts.year}`,
  };
}
