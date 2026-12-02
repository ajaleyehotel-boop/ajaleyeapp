import type { Metadata } from "next";
import { AccountPasswordForm } from "@/components/AccountPasswordForm";
import "../account-password/password.css";
export const metadata: Metadata = { title: "Reset Login Password | Ajaleye Hotel", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function Page() { return <main className="account-access-page"><AccountPasswordForm portal="owner" emailToken/></main>; }
