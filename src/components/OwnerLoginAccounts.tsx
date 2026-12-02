"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

type Account = { id: string; name: string; email: string; staffId: string | null; role: string; active: boolean; passwordChangeRequired: boolean; accountRecoveryEmail: string | null };
type Issued = { identifier: string; temporaryPassword: string; portal: string };
const stationNames = [["RCP-01", "Reception POS"], ["IBR-01", "Indoor Bar POS"], ["LNG-01", "Lounge POS"], ["KIT-01", "Kitchen Station"]];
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
  async function issue(body: object) {
    setBusy(true); setMessage(""); setIssued(null);
    try {
      const response = await fetch("/api/owner/login-accounts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setIssued(result); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Please try again."); }
    finally { setBusy(false); }
  }
  async function removeManager(account: Account) {
    if (!confirm(`Remove ${account.name}'s manager login? They will lose access, and existing sessions and reset links will be revoked.`)) return;
    setBusy(true); setIssued(null); setMessage("");
    try {
      const response = await fetch("/api/owner/login-accounts", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: account.id }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(result.message); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Please try again."); }
    finally { setBusy(false); }
  }
  return <section id="login-accounts" className="staff-panel login-account-admin">
    <header><h2>Manager, POS &amp; Kitchen Logins</h2></header>
    <p>Register a manager or issue station login details. Each temporary password must be changed before sign-in. Employee action PINs are managed separately.</p>
    {message && <p role="alert">{message}</p>}
    {issued && <article className="initial-credentials" aria-label="New temporary login details">
      <h3>Save these login details privately</h3><p>Login ID: <strong>{issued.identifier}</strong></p><p>Temporary password: <code>{issued.temporaryPassword}</code></p>
      <p>Shown once. Share privately with the responsible person, then ask them to choose their own password.</p>
      <Link href={`/account-password?portal=${issued.portal}`}>Open password setup</Link><button type="button" onClick={() => setIssued(null)}>Hide login details</button>
    </article>}
    <form className="login-account-form" onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget); void issue({ kind: "manager", name: form.get("name"), email: form.get("email") }); }}>
      <h3>Register a manager</h3><label>Manager name<input name="name" required minLength={2} maxLength={120}/></label><label>Manager email<input name="email" type="email" required maxLength={180}/></label>
      <button className="r7-gold" disabled={busy}>Register Manager &amp; Generate Login</button>
    </form>
    {accounts.filter(a => a.role === "MANAGER").map(account => <article className="login-account-row" key={account.id}><span><strong>{account.name}</strong><small>{account.email} · {!account.active ? "Login access removed" : account.passwordChangeRequired ? "Password setup pending" : "Password set"}</small></span>{account.active && <div><button disabled={busy} onClick={() => { if (confirm(`Issue a new temporary password for ${account.name}? Existing sessions and the current password will stop working.`)) void issue({ kind: "manager-reset", userId: account.id }); }}>Reissue Temporary Login</button><button disabled={busy} onClick={() => void removeManager(account)}>Remove Manager Login</button></div>}</article>)}
    <h3>POS centres and Kitchen</h3>
    {stationNames.map(([id, name]) => {
      const account = accounts.find(a => a.staffId === id);
      return <form key={id} className="login-account-form" onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget); if (confirm(`Issue a new temporary password for ${name}? Its current password and sessions will stop working.`)) void issue({ kind: "station", stationId: id, recoveryEmail: form.get("recoveryEmail") }); }}>
        <h4>{name} · {id}</h4><p>{account?.passwordChangeRequired ? "Password setup pending" : account ? "Account configured" : "Not yet registered"}</p>
        <label>Recovery email<input name="recoveryEmail" type="email" required defaultValue={account?.accountRecoveryEmail ?? ""} key={`${id}-${account?.accountRecoveryEmail}`} placeholder="Email controlled by hotel management"/></label>
        <button disabled={busy} className="r7-gold">Generate Temporary Login</button>
      </form>;
    })}
  </section>;
}
