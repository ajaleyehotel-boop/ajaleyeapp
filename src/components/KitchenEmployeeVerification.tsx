"use client";

import { useState } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";

export type KitchenEmployeeProof = {
  token: string;
  expiresAt: number;
  deviceId: string;
  employee: { id: string; name: string; staffId: string };
};

export function KitchenEmployeeVerification({ onVerified }: { onVerified: (proof: KitchenEmployeeProof) => void }) {
  const [staffId, setStaffId] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function verify(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const deviceId = localStorage.getItem("ajaleye-kitchen-device") ?? crypto.randomUUID();
      localStorage.setItem("ajaleye-kitchen-device", deviceId);
      const response = await fetch("/api/kitchen/verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ staffId, pin, deviceId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Kitchen verification failed.");
      setStaffId("");
      setPin("");
      onVerified({ ...result, deviceId });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Kitchen verification failed.");
    } finally {
      setPin("");
      setBusy(false);
    }
  }

  return <form className="kitchen-employee-verification" onSubmit={event => void verify(event)}>
    <ShieldCheck/>
    <div><strong>Confirm the Kitchen employee</strong><span>Required again for every saved Kitchen action.</span></div>
    <input aria-label="Kitchen employee Staff ID" placeholder="Staff ID" autoComplete="off" required maxLength={80} value={staffId} onChange={event => setStaffId(event.target.value.toUpperCase())}/>
    <span className="kitchen-pin-field"><KeyRound/><input aria-label="Four-digit Kitchen staff PIN" placeholder="4-digit PIN" type="password" inputMode="numeric" pattern="[0-9]{4}" minLength={4} maxLength={4} autoComplete="off" required value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))}/></span>
    <button className="r7-gold" disabled={busy}>{busy ? "Checking…" : "Verify for one action"}</button>
    {error && <p role="alert">{error}</p>}
  </form>;
}
