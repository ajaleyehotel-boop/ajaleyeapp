"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { accountLoginPath, type AccountPortal } from "@/lib/account-password-policy";

function PasswordField({ label, ...props }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const [visible, setVisible] = useState(false);
  const id = useId();

  return <div className="account-password-field">
    <label htmlFor={id}>{label}</label>
    <div className="account-password-input">
      <input {...props} id={id} type={visible ? "text" : "password"}/>
      <button type="button" aria-controls={id} aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`} onClick={() => setVisible(value => !value)}>
        {visible ? <EyeOff size={20} aria-hidden="true"/> : <Eye size={20} aria-hidden="true"/>}
      </button>
    </div>
  </div>;
}

export function AccountPasswordForm({ portal, initialRecover = false, emailToken = false }: { portal: AccountPortal; initialRecover?: boolean; emailToken?: boolean }) {
  const [recover, setRecover] = useState(initialRecover), [message, setMessage] = useState(""), [success, setSuccess] = useState(false), [busy, setBusy] = useState(false), [token, setToken] = useState(""), [loaded, setLoaded] = useState(!emailToken);
  const capturedToken = useRef<string | null>(null);
  const passwordLength = portal === "staff" || portal === "kitchen" ? 4 : 6;
  const newPasswordPattern = emailToken ? "(?:[0-9]{4}|[0-9]{6})" : `[0-9]{${passwordLength}}`;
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
      {!emailToken && <label>{portal === "staff" || portal === "kitchen" ? "Station username" : "Email or account ID"}<input name="identifier" autoComplete="username" required maxLength={180}/></label>}
      {!emailToken && !recover && <PasswordField label="Temporary or current password" name="currentPassword" autoComplete="current-password" required maxLength={portal === "owner" ? undefined : 128}/>}
      {(emailToken || !recover) && <>
        <p>{emailToken ? "Use six digits for an owner or manager password, or four digits for a staff PIN." : passwordLength === 4 ? "Use exactly four digits for your PIN." : "Use exactly six digits for your new password."}</p>
        <PasswordField label="New password" name="password" autoComplete="new-password" required inputMode="numeric" pattern={newPasswordPattern} maxLength={emailToken ? 6 : passwordLength}/>
        <PasswordField label="Confirm new password" name="confirmPassword" autoComplete="new-password" required inputMode="numeric" pattern={newPasswordPattern} maxLength={emailToken ? 6 : passwordLength}/>
      </>}
      <button className="gold-button" disabled={busy}>{busy ? "Please wait…" : recover && !emailToken ? "Send Reset Link" : "Save New Password"}</button>
    </form>)}
    {!emailToken && !success && <button className="account-text-button" onClick={() => { setRecover(!recover); setMessage(""); }}>{recover ? "I have my temporary/current password" : "I forgot my password"}</button>}
    {emailToken ? <nav>{(["owner", "manager", "staff", "kitchen"] as const).map(p => <Link key={p} href={accountLoginPath(p)}>{p === "staff" ? "POS" : p} sign in</Link>)}</nav> : <Link href={accountLoginPath(portal)}>Return to {portal === "staff" ? "POS" : portal} sign in</Link>}
  </section>;
}
