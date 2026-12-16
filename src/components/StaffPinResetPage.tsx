"use client";
import { useState } from "react";
import { KeyRound, Mail, ShieldCheck } from "lucide-react";
import { LockCard } from "@/components/StaffRemainingShared";
import styles from "./StaffPinResetPage.module.css";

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
  return <div className={styles.layout}>
    <section className={styles.card} aria-labelledby="pin-reset-title">
      <header className={styles.heading}>
        <span className={styles.icon}><KeyRound size={23} aria-hidden="true"/></span>
        <div><h2 id="pin-reset-title">Request a PIN reset</h2><p>Send a private reset link to the employee’s registered email.</p></div>
      </header>
      <form className={styles.form} onSubmit={event => void submit(event)} aria-busy={busy}>
        <label htmlFor="pin-reset-staff-id">Staff ID</label>
        <input id="pin-reset-staff-id" name="staffId" required minLength={2} maxLength={80} autoComplete="off"
          autoCapitalize="characters" spellCheck={false} value={staffId}
          onChange={event => setStaffId(event.target.value.toUpperCase())} placeholder="e.g. TUNAD"/>
        <button type="submit" disabled={busy || staffId.trim().length < 2}>
          <Mail size={18} aria-hidden="true"/> {busy ? "Sending…" : "Send Reset Link"}
        </button>
        {message && <p className={error ? styles.error : styles.success} role={error ? "alert" : "status"}>{message}</p>}
      </form>
    </section>
    <aside className={`${styles.card} ${styles.help}`} aria-labelledby="pin-reset-help">
      <header className={styles.heading}>
        <span className={styles.icon}><ShieldCheck size={23} aria-hidden="true"/></span>
        <h2 id="pin-reset-help">What happens next</h2>
      </header>
      <ol>
        <li>The employee opens the link from their email within 15 minutes.</li>
        <li>They set a new four-digit PIN on their own device.</li>
        <li>They use their Staff ID and new PIN to verify protected actions.</li>
      </ol>
    </aside>
    {showLockCard && <div className={styles.station}><LockCard/></div>}
  </div>;
}
