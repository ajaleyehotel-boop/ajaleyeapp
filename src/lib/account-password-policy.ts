import { z } from "zod";

export const accountPortal = z.enum(["owner", "manager", "staff", "kitchen"]);
export type AccountPortal = z.infer<typeof accountPortal>;
export const newAccountPassword = z.string().min(12, "Use at least 12 characters.").max(128, "Use no more than 128 characters.")
  .refine(value => /[a-z]/.test(value) && /[A-Z]/.test(value) && /[0-9]/.test(value) && /[^a-zA-Z0-9]/.test(value), "Include uppercase, lowercase, a number and a symbol.")
  .refine(value => new TextEncoder().encode(value).length <= 72, "Use no more than 72 bytes for your password.");
export const accountLoginPath = (portal: AccountPortal) => portal === "staff" ? "/staff/login" : `/${portal}/login`;
export function accountCanUsePortal(user: { role: string; staffId: string | null; permissions: string[] }, portal: AccountPortal) {
  if (portal === "owner") return user.role === "OWNER";
  if (portal === "manager") return ["OWNER", "MANAGER"].includes(user.role);
  if (portal === "kitchen") return user.role === "STAFF" && user.staffId === "KIT-01" && user.permissions.includes("kitchen.station") && !user.permissions.includes("pos.login");
  return user.role === "STAFF" && ["RCP-01", "IBR-01", "LNG-01"].includes(user.staffId ?? "") && user.permissions.includes("pos.login");
}
