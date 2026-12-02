"use client";
import { useState } from "react";
import { KeyRound, Mail, ShieldCheck } from "lucide-react";
import { LockCard } from "@/components/StaffRemainingShared";

export function StaffPinResetPage({ showLockCard = true }: { showLockCard?: boolean }) {
  const [staffId, setStaffId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage(""); setError(false);
    try {
      const response = await fetch("/api/staff/pin-reset/request", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ staffId }) });
      const result = await response.json(); setError(!response.ok); setMessage(response.ok ? result.message : result.error); if (response.ok) setStaffId("");
    } catch { setError(true); setMessage("The reset request could not reach the server. Check the connection and try again."); }
    finally { setBusy(false); }
  }
  return <div className="st8"><section className="r7-panel"><header><KeyRound/><div><h2>Email a Staff PIN Reset</h2><p>This does not reveal, replace, or sign in as the employee. It sends a private one-time link to the email already registered for that Staff ID.</p></div></header><form className="st8-form" onSubmit={event => void submit(event)}><label>Staff ID<input required minLength={2} maxLength={80} autoComplete="off" value={staffId} onChange={event => setStaffId(event.target.value.toUpperCase())} placeholder="e.g. TUNAD"/></label><button className="r7-gold" disabled={busy}>{busy ? "Sending…" : <><Mail size={18}/> Send Private Reset Link</>}</button>{message && <p className={error ? "r7-notice st8-danger" : "r7-notice"} role="status">{message}</p>}</form></section><section className="r7-panel"><header><ShieldCheck/><div><h2>How staff PINs work</h2><p>The link expires after 15 minutes and works once. The employee creates exactly four digits on their own device. The PIN is requested again for every protected hotel action and never signs the employee in.</p></div></header><p className="st8-muted">Do not ask staff to share their PIN. Owner, manager and shared station passwords remain separate and must stay strong.</p></section>{showLockCard&&<LockCard/>}</div>;
}
