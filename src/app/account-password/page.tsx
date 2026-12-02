import type { Metadata } from "next";
import { AccountPasswordForm } from "@/components/AccountPasswordForm";
import { accountPortal } from "@/lib/account-password-policy";
import "./password.css";
export const metadata: Metadata = { title: "Login Password | Ajaleye Hotel", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default async function Page({ searchParams }: { searchParams: Promise<{ portal?: string; mode?: string }> }) {
  const query = await searchParams;
  const portal = accountPortal.safeParse(query.portal);
  return <main className="account-access-page"><AccountPasswordForm portal={portal.success ? portal.data : "owner"} initialRecover={query.mode === "recover"}/></main>;
}
