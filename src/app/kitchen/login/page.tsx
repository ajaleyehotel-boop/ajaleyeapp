import type { Metadata } from "next";
import { KitchenLoginForm } from "@/components/KitchenLoginForm";

export const metadata: Metadata = { title: "Station Sign In" };

export default function KitchenLoginPage() {
  return <main className="staff-login-page kitchen-login-page"><section className="staff-login-photo" aria-label="Ajaleye Hotel kitchen"/><section className="staff-login-panel"><KitchenLoginForm/></section></main>;
}
