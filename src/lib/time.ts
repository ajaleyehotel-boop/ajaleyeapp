export type ShiftName = "Day Shift" | "Evening Shift" | "Night Shift";

export function getShiftForHour(hour: number): ShiftName {
  if (hour >= 6 && hour < 14) return "Day Shift";
  if (hour >= 14 && hour < 22) return "Evening Shift";
  return "Night Shift";
}

export function getHourInTimeZone(date: Date, timeZone: string) {
  return Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(date));
}

export function getGreetingForHour(hour: number) {
  if (hour >= 5 && hour < 12) return "Good Morning";
  if (hour >= 12 && hour < 17) return "Good Afternoon";
  if (hour >= 17) return "Good Evening";
  return "Good Night";
}
