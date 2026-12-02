import type { Metadata } from "next";
import { StaffPinResetForm } from "@/components/StaffPinResetForm";
import "../staff/staff-auth.css";
import "../staff/staff-auth-compact.css";
import "./pin-reset.css";

export const metadata: Metadata = { title: "Set Staff PIN | Ajaleye Hotel", description: "Set a private staff transaction PIN from a one-time email link.", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function Page() {
  return <main className="staff-login-page staff-pin-reset-public"><section className="staff-login-photo" aria-label="Ajaleye Hotel reception"/><section className="staff-login-panel"><StaffPinResetForm/></section></main>;
}
