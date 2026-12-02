import Link from "next/link";
import type { AccountPortal } from "@/lib/account-password-policy";
export function AccountPasswordLinks({ portal }: { portal: AccountPortal }) {
  return <div className="account-password-links"><p>Using an initial password? Change it before signing in.</p><Link href={`/account-password?portal=${portal}`}>Set / change login password</Link><span> · </span><Link href={`/account-password?portal=${portal}&mode=recover`}>Forgot password?</Link></div>;
}
