const prefix = "pos-login.";
const suffix = "@station.ajaleye.invalid";

export const stationLoginEmail = (username: string) => `${prefix}${username.trim().toLowerCase()}${suffix}`;

export function stationUsername(email: string) {
  return email.startsWith(prefix) && email.endsWith(suffix)
    ? email.slice(prefix.length, -suffix.length)
    : null;
}
