"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { accountLoginPath, type AccountPortal } from "@/lib/account-password-policy";

export function AccountPasswordForm({ portal, initialRecover = false, emailToken = false }: { portal: AccountPortal; initialRecover?: boolean; emailToken?: boolean }) {
  const [recover, setRecover] = useState(initialRecover), [message, setMessage] = useState(""), [success, setSuccess] = useState(false), [busy, setBusy] = useState(false), [token, setToken] = useState(""), [loaded, setLoaded] = useState(!emailToken);
  const capturedToken = useRef<string | null>(null);
  useEffect(() => {
    if (!emailToken) return;
    const value = capturedToken.current ?? new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
    capturedToken.current = value;
    if (value) window.history.replaceState(null, "", "/account-password-reset");
    let active = true;
    queueMicrotask(() => { if (active) { setToken(value); setLoaded(true); } });
    return () => { active = false; };
  }, [emailToken]);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget, values = Object.fromEntries(new FormData(form));
    setBusy(true); setMessage("");
    try {
      const endpoint = emailToken ? "complete" : recover ? "request" : "change";
      const response = await fetch(`/api/account-password/${endpoint}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...values, portal, ...(emailToken ? { token } : {}) }) });
      const body = await response.json();
      setMessage(response.ok ? body.message : body.error);
      if (response.ok) { form.reset(); setSuccess(true); setToken(""); }
    } catch { setMessage("Could not reach the server. Check your connection and try again."); }
    finally { setBusy(false); }
  }
  return <section className="account-access-card"><h1>{success ? "Request complete" : emailToken ? "Reset login password" : recover ? "Recover login password" : "Set or change login password"}</h1>
    <p>{emailToken ? "Use this private link once to choose a new password." : recover ? "A private reset link goes to the registered recovery email. Shared station links go to the email set by the owner." : "Enter your temporary or current password, then choose your own password. This does not sign you in."}</p>
    {message && <p role={success ? "status" : "alert"} className={success ? "account-success" : "form-error"}>{message}</p>}
    {!success && (!loaded ? <p>Checking the link…</p> : emailToken && !token ? <p role="alert">This link is missing or has already been removed from the address bar. Request a fresh reset link.</p> : <form onSubmit={event => void submit(event)}>
      {!emailToken && <label>{portal === "staff" || portal === "kitchen" ? "Station ID" : "Email or account ID"}<input name="identifier" autoComplete="username" required maxLength={180}/></label>}
      {!emailToken && !recover && <label>Temporary or current password<input name="currentPassword" type="password" autoComplete="current-password" required minLength={8} maxLength={128}/></label>}
      {(emailToken || !recover) && <><p>Use at least 12 characters, including uppercase, lowercase, a number and a symbol.</p><label>New password<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={128}/></label><label>Confirm new password<input name="confirmPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={128}/></label></>}
      <button className="gold-button" disabled={busy}>{busy ? "Please wait…" : recover && !emailToken ? "Send Reset Link" : "Save New Password"}</button>
    </form>)}
    {!emailToken && !success && <button className="account-text-button" onClick={() => { setRecover(!recover); setMessage(""); }}>{recover ? "I have my temporary/current password" : "I forgot my password"}</button>}
    {emailToken ? <nav>{(["owner", "manager", "staff", "kitchen"] as const).map(p => <Link key={p} href={accountLoginPath(p)}>{p === "staff" ? "POS" : p} sign in</Link>)}</nav> : <Link href={accountLoginPath(portal)}>Return to {portal === "staff" ? "POS" : portal} sign in</Link>}
  </section>;
}
