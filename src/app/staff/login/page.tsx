import type { Metadata } from "next";
import { StaffLoginForm } from "@/components/StaffLoginForm";
import "../staff-auth.css";
import "../staff-auth-compact.css";

export const metadata: Metadata = { title: "POS Centre Login | Ajaleye Hotel", description: "Sign in to an Ajaleye POS centre. Staff verify separately for each customer transaction." };

export default function StaffLoginPage() {
  return <main className="staff-login-page">
    <section className="staff-login-photo" aria-label="Ajaleye Hotel reception" />
    <section className="staff-login-panel"><StaffLoginForm/></section>
  </main>;
}
