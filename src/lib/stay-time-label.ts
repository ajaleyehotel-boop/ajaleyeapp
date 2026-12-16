const stayTime = new Intl.DateTimeFormat("en-NG", {
  day: "2-digit", month: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit",
  hour12: true, timeZone: "Africa/Lagos",
});

export function stayTimeLabel(iso: string) {
  return `${stayTime.format(new Date(iso))} WAT`;
}
