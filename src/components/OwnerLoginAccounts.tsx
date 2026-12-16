"use client";
import { PersonNameInput } from "@/components/PersonNameInput";
import { useEffect, useState } from "react";
import Link from "next/link";
import { stationUsername } from "@/lib/station-login";

type Account = { id: string; name: string; email: string; staffId: string | null; role: string; active: boolean; passwordChangeRequired: boolean; accountRecoveryEmail: string | null };
type Issued = { account: Account; identifier: string; temporaryPassword: string; portal: string };
const stationNames = [["RCP-01", "Reception Station"], ["IBR-01", "Bar Services Station (IBR-01)"], ["LNG-01", "Bar Services Station (LNG-01)"], ["KIT-01", "Kitchen Station"], ["CWS-01", "Car Wash Station"]];
export function OwnerLoginAccounts() {
  const [accounts, setAccounts] = useState<Account[]>([]), [issued, setIssued] = useState<Issued | null>(null), [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  async function load() {
    const response = await fetch("/api/owner/login-accounts", { cache: "no-store" });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "Could not load login accounts.");
    setAccounts(body.accounts);
  }
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/owner/login-accounts", { cache: "no-store", signal: controller.signal })
      .then(async response => { if (!response.ok) throw new Error("Load failed"); return response.json(); })
      .then(body => setAccounts(body.accounts))
      .catch(() => { if (!controller.signal.aborted) setMessage("Login accounts could not be loaded. Refresh to retry."); });
    return () => controller.abort();
  }, []);
  async function issue(body: object, form?: HTMLFormElement) {
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/owner/login-accounts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      form?.reset();
      if (result.temporaryPassword) setIssued(result);
      else setMessage(result.message);
      setAccounts(current => [...current.filter(account => account.id !== result.account.id), result.account]
        .sort((a, b) => a.name.localeCompare(b.name)));
    } catch (error) { setMessage(error instanceof Error ? error.message : "Please try again."); }
    finally { setBusy(false); }
  }
  async function removeLogin(account: Account, stationId?: string) {
    if (!confirm(`Remove the login for ${account.name}? Existing sessions and reset links will be revoked.`)) return;
    setBusy(true); setIssued(null); setMessage("");
    try {
      const response = await fetch("/api/owner/login-accounts", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify(stationId ? { stationId } : { userId: account.id }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(result.message); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Please try again."); }
    finally { setBusy(false); }
  }
  return <section id="login-accounts" className="staff-panel login-account-admin">
    <header><h2>Manager &amp; Station Logins</h2></header>
    <p>Manage supervisor accounts and shared terminal logins here. Use Register Employee for individual staff IDs and private action PINs.</p>
    {message && <p role="alert">{message}</p>}
    {issued && <article className="initial-credentials" aria-label="New temporary login details">
      <h3>Save these login details privately</h3>
      <p>Manager: <strong>{issued.account.name}</strong></p>
      {issued.account.staffId && <p>Staff ID: <strong>{issued.account.staffId}</strong></p>}
      <p>Email: <strong>{issued.identifier}</strong></p><p>Temporary password: <code>{issued.temporaryPassword}</code></p>
      <p>The temporary password is shown once. Share it privately with the manager, who can use their Staff ID or email to set a new six-digit password.</p>
      <Link href={`/account-password?portal=${issued.portal}`}>Open manager password setup</Link><button type="button" onClick={() => setIssued(null)}>Hide login details</button>
    </article>}
    <form className="login-account-form" onSubmit={event => { event.preventDefault(); const element = event.currentTarget; const form = new FormData(element); void issue({ kind: "manager", name: form.get("name"), email: form.get("email") }, element); }}>
      <h3>Register a manager</h3><label>Manager name<PersonNameInput name="name" required minLength={2} maxLength={120}/></label><label>Manager email<input name="email" type="email" required maxLength={180}/></label>
      <button className="r7-gold" disabled={busy}>Register Manager &amp; Generate Login</button>
    </form>
    {accounts.filter(a => a.role === "MANAGER").map(account => <article className="login-account-row" key={account.id}><span><strong>{account.name}</strong><small>{account.email} · {!account.active ? "Login access removed" : account.passwordChangeRequired ? "Password setup pending" : "Password set"}</small></span>{account.active && <div><button disabled={busy} onClick={() => { if (confirm(`Issue a new temporary password for ${account.name}? Existing sessions and the current password will stop working.`)) void issue({ kind: "manager-reset", userId: account.id }); }}>Reissue Temporary Login</button><button disabled={busy} onClick={() => void removeLogin(account)}>Remove Manager Login</button></div>}</article>)}
    <h3>Shared Station Logins</h3>
    {stationNames.map(([id, name]) => {
      const account = accounts.find(a => a.staffId === id);
      const username = account?.active ? stationUsername(account.email) : null;
      return <details key={id} className="login-account-form">
        <summary><strong>{name}</strong> · {account?.active ? `Active (${username || id})` : "Ready to register"}</summary>
        <form className="st8-form" key={account?.email} onSubmit={event => {
          event.preventDefault();
          const element = event.currentTarget;
          const form = new FormData(element);
          if (account?.active && !confirm(`Replace the login for ${name}? Existing sessions will end.`)) return;
          void issue({ kind: "station", stationId: id, username: form.get("username"), pin: form.get("pin"), recoveryEmail: form.get("recoveryEmail") }, element);
        }}>
          <label>Username<input name="username" required autoComplete="off" minLength={3} maxLength={40} defaultValue={username || ""}/></label>
          <label>Four-digit PIN<input name="pin" type="password" autoComplete="new-password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required/></label>
          <label>Recovery email (optional)<input name="recoveryEmail" type="email" defaultValue={account?.accountRecoveryEmail ?? ""}/></label>
          <button disabled={busy} className="r7-gold">{account?.active ? "Save New Login" : "Register Station"}</button>
          {account?.active && <button type="button" disabled={busy} onClick={() => void removeLogin(account, id)}>Delete Station Login</button>}
        </form>
      </details>;
    })}
  </section>;
}
