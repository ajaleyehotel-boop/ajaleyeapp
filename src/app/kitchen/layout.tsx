import type { Metadata } from "next";
import "../staff/staff-auth.css";
import "../staff/staff-auth-compact.css";
import "./kitchen.css";

export const metadata: Metadata = {
  title: { default: "Kitchen Station | Ajaleye Hotel", template: "%s | Ajaleye Kitchen" },
  description: "Independent Ajaleye Kitchen production and issue records.",
  manifest: "/kitchen.webmanifest",
  robots: { index: false, follow: false },
};

export default function KitchenLayout({ children }: { children: React.ReactNode }) {
  return children;
}
