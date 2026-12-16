import { z } from "zod";
import { isAuthorizedOwnerEmail } from "@/lib/owner-access";

export const accountPortal = z.enum(["owner", "manager", "staff", "kitchen"]);
export type AccountPortal = z.infer<typeof accountPortal>;
const sixDigitPassword = z.string().regex(/^[0-9]{6}$/, "Enter exactly six digits for an owner or manager password.");
const fourDigitPin = z.string().regex(/^[0-9]{4}$/, "Enter exactly four digits for a staff PIN.");
export const newAccountPassword = z.string().regex(/^(?:[0-9]{4}|[0-9]{6})$/, "Enter six digits for an owner or manager password, or four digits for a staff PIN.");
export const passwordForRole = (role: string) => role === "STAFF" ? fourDigitPin : sixDigitPassword;
export const accountLoginPath = (portal: AccountPortal) => portal === "staff" ? "/staff/login" : `/${portal}/login`;
export function accountCanUsePortal(user: { role: string; email?: string; staffId: string | null; permissions: string[] }, portal: AccountPortal) {
  if (user.role === "OWNER") return isAuthorizedOwnerEmail(user.email) && (portal === "owner" || portal === "manager");
  if (portal === "owner") return false;
  if (portal === "manager") return user.role === "MANAGER";
  if (portal === "kitchen") return user.role === "STAFF" && user.staffId === "KIT-01" && user.permissions.includes("kitchen.station") && !user.permissions.includes("pos.login");
  if (user.staffId === "CWS-01") return user.role === "STAFF" && user.permissions.includes("car-wash.station");
  return user.role === "STAFF" && ["RCP-01", "IBR-01", "LNG-01"].includes(user.staffId ?? "") && user.permissions.includes("pos.login");
}
