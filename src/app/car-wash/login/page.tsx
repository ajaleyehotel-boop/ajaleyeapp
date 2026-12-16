import type { Metadata } from "next";
import { StaffLoginForm } from "@/components/StaffLoginForm";
import "../../staff/staff-auth.css";
import "../../staff/staff-auth-compact.css";

export const metadata: Metadata = { title: "Car Wash Sign In | Ajaleye" };

export default function Page() {
  return <main className="staff-login-page">
    <section className="staff-login-photo" aria-label="Ajaleye"/>
    <section className="staff-login-panel"><StaffLoginForm carWash/></section>
  </main>;
}
