"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, KeyRound, ShieldCheck } from "lucide-react";
import { StaffBrand } from "@/components/StaffSidebar";

export function StaffPinResetForm() {
  const [token, setToken] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const [busy, setBusy] = useState(false);
  const capturedToken = useRef<string | null>(null);
  useEffect(() => {
    const value = capturedToken.current ?? new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
    capturedToken.current = value;
    if (value) window.history.replaceState(null, "", "/staff-pin-reset");
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setToken(value);
      setLoaded(true);
    });
    return () => { active = false; };
  }, []);
  const digits = (value: string) => value.replace(/\D/g, "").slice(0, 4);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setMessage("");
    if (pin.length !== 4 || confirmPin.length !== 4) { setMessage("Enter the same four-digit PIN twice."); return; }
    if (pin !== confirmPin) { setMessage("The PINs do not match."); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/staff/pin-reset/complete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, pin, confirmPin }) });
      const result = await response.json(); setMessage(response.ok ? result.message : result.error); setSuccess(response.ok); if (response.ok) { setToken(""); setPin(""); setConfirmPin(""); }
    } catch { setMessage("The reset could not reach the server. Check the connection and try again."); }
    finally { setBusy(false); }
  }
  return <div className="staff-login-form"><StaffBrand/><div className="staff-login-heading"><KeyRound/><h1>{success ? "PIN Saved" : "Set Staff PIN"}</h1><p>{success ? "Return to the appropriate hotel station" : "Private employee verification"}</p></div>{success ? <><p className="pin-reset-note pin-reset-success"><ShieldCheck/> {message}</p><Link className="staff-login-submit pin-reset-back" href="/staff/login">Return to Service Station Sign In <ArrowRight/></Link><Link className="pin-reset-back" href="/kitchen/login">Return to Kitchen Station</Link></> : loaded && token ? <form onSubmit={event => void submit(event)}><p className="pin-reset-note"><ShieldCheck/> Choose four digits that only you know. This PIN verifies one protected action at a time and does not keep you signed in.</p><label>New four-digit PIN<span className="staff-login-field"><KeyRound/><input name="pin" type="password" inputMode="numeric" pattern="[0-9]{4}" minLength={4} maxLength={4} autoComplete="new-password" required value={pin} onChange={event => setPin(digits(event.target.value))} aria-label="New four-digit PIN"/></span></label><label>Confirm PIN<span className="staff-login-field"><KeyRound/><input name="confirmPin" type="password" inputMode="numeric" pattern="[0-9]{4}" minLength={4} maxLength={4} autoComplete="new-password" required value={confirmPin} onChange={event => setConfirmPin(digits(event.target.value))} aria-label="Confirm four-digit PIN"/></span></label>{message && <p className="staff-login-error" role="alert">{message}</p>}<button className="staff-login-submit" disabled={busy}>{busy ? "Saving…" : <>Save Private PIN <ArrowRight/></>}</button></form> : loaded ? <><p className="staff-login-error" role="alert">This reset link is missing, invalid, or has already been removed from the address bar. Request a new link from an authorized hotel station.</p><Link className="pin-reset-back" href="/staff/login">Return to Service Station Sign In</Link><Link className="pin-reset-back" href="/kitchen/login">Return to Kitchen Station</Link></> : <p className="pin-reset-note">Checking the reset link…</p>}</div>;
}
