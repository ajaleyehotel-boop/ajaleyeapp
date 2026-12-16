"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowUpRight, KeyRound } from "lucide-react";
import { stationUsername } from "@/lib/station-login";
import styles from "./CarWashPortal.module.css";

const endpoint = "/api/owner/login-accounts?scope=car-wash";

export function CarWashStationLogin() {
  const [username, setUsername] = useState("");
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    let activeRequest = true;
    void fetch(endpoint).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (!activeRequest) return;
      const account = result.accounts[0];
      setActive(!!account?.active);
      setUsername(account?.active ? stationUsername(account.email) ?? "" : "");
      setLoaded(true);
    }).catch(() => { if (activeRequest) setLoadFailed(true); });
    return () => { activeRequest = false; };
  }, [loadAttempt]);

  async function submit(method: "POST" | "DELETE", form?: HTMLFormElement) {
    if (busy || !loaded) return;
    const fields = form ? Object.fromEntries(new FormData(form)) : {};
    setMessage("");
    setError("");
    setBusy(true);
    try {
      const response = await fetch(endpoint, {
        method, headers: { "Content-Type": "application/json" },
        body: JSON.stringify(method === "POST" ? { kind: "station", stationId: "CWS-01", ...fields } : { stationId: "CWS-01" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setActive(method === "POST");
      setUsername(method === "POST" ? stationUsername(result.account.email) ?? "" : "");
      form?.reset();
      setConfirmRemove(false);
      setMessage(result.message);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not update the sign-in details.");
    } finally { setBusy(false); }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit("POST", event.currentTarget);
  }

  return <section className={`${styles.panel} ${styles.stationLogin}`} aria-labelledby="car-wash-station-heading">
    <header className={styles.stationLoginHeader}>
      <span className={styles.stationLoginIcon}><KeyRound size={22} aria-hidden="true"/></span>
      <div>
        <h2 id="car-wash-station-heading">Car Wash Station Login</h2>
        <p>Manage the credentials workers use to sign in to the Car Wash portal.</p>
      </div>
    </header>
    <div className={styles.stationLoginStatus}>
      <span role="status" data-active={active}>{loaded ? active ? "Login active" : "Login not set up" : loadFailed ? "Login status unavailable" : "Checking login…"}</span>
      <Link href="/car-wash/login">Open station sign-in <ArrowUpRight size={16} aria-hidden="true"/></Link>
    </div>
    {loadFailed && <div className={styles.stationLoginActions}>
      <p role="alert">Could not load the station login.</p>
      <button type="button" onClick={() => { setLoadFailed(false); setLoadAttempt(attempt => attempt + 1); }}>Retry</button>
    </div>}
    {loaded && <form onSubmit={save}>
      <fieldset disabled={busy || confirmRemove} className={styles.stationLoginFields}>
        <label htmlFor="car-wash-station-username">Station username
          <input id="car-wash-station-username" name="username" value={username} onChange={event => setUsername(event.target.value)}
            autoComplete="username" autoCapitalize="none" spellCheck={false} minLength={3} maxLength={40}
            pattern={String.raw`[a-zA-Z0-9][a-zA-Z0-9._\-]{2,39}`} required/>
        </label>
        <label htmlFor="car-wash-station-pin">{active ? "New station PIN" : "Station PIN"}
          <input id="car-wash-station-pin" name="pin" type="password" autoComplete="new-password" inputMode="numeric"
            pattern="[0-9]{4}" maxLength={4} aria-describedby="car-wash-station-pin-hint" required/>
          <small id="car-wash-station-pin-hint">Enter exactly four digits.</small>
        </label>
      </fieldset>
      <div className={styles.stationLoginActions}>
        <button type="submit" disabled={busy || confirmRemove} className={styles.gold}>{busy && !confirmRemove ? "Saving…" : active ? "Save login changes" : "Register login"}</button>
        {active && !confirmRemove && <button disabled={busy} type="button" onClick={() => setConfirmRemove(true)}>Delete Station Login</button>}
      </div>
    </form>}
    {active && confirmRemove && <div className={styles.stationLoginRemoval}>
      <p>Remove this login? Workers will lose access through these credentials.</p>
      <div className={styles.stationLoginActions}>
        <button disabled={busy} type="button" onClick={() => void submit("DELETE")}>{busy ? "Removing…" : "Confirm removal"}</button>
        <button disabled={busy} type="button" onClick={() => setConfirmRemove(false)}>Cancel</button>
      </div>
    </div>}
    {message && <p className={styles.stationLoginFeedback} role="status">{message}</p>}
    {error && <p className={styles.stationLoginFeedback} role="alert">{error}</p>}
  </section>;
}
