"use client";
import { ManualPinKeypad } from "@/components/ManualPinKeypad";

import { useState } from "react";
import { ShieldCheck } from "lucide-react";

export type KitchenEmployeeProof = {
  token: string;
  expiresAt: number;
  deviceId: string;
  employee: { id: string; name: string; staffId: string };
};

export function getKitchenDeviceId() {
  const id = localStorage.getItem("ajaleye-kitchen-device") ?? crypto.randomUUID();
  localStorage.setItem("ajaleye-kitchen-device", id);
  return id;
}

export function KitchenEmployeeVerification({ onVerified, submitLabel = "Verify for one action" }: { onVerified: (proof: KitchenEmployeeProof) => void; submitLabel?: string }) {
  const [staffId, setStaffId] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [signInRequired,setSignInRequired] = useState(false);

  async function verify(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSignInRequired(false);
    try {
      const deviceId = getKitchenDeviceId();
      const response = await fetch("/api/kitchen/verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ staffId, pin, deviceId }),
      });
      const result = await response.json();
      if (!response.ok) {
        setSignInRequired(response.status === 403 && result.code === "KITCHEN_SESSION_REQUIRED");
        throw new Error(result.error ?? "Kitchen verification failed.");
      }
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
    <div><strong>Confirm the Kitchen employee</strong><span>Verify to accept or issue this ticket.</span></div>
    <input aria-label="Kitchen employee Staff ID" placeholder="Staff ID" autoComplete="off" required maxLength={80} value={staffId} onChange={event => setStaffId(event.target.value.toUpperCase())}/>
    <ManualPinKeypad label="Four-digit Kitchen staff PIN" value={pin} onChange={setPin} disabled={busy}/>
    <button type="submit" className="r7-gold" disabled={busy || pin.length !== 4}>{busy ? "Checking…" : submitLabel}</button>
    {error && <p role="alert">{error} {signInRequired && <a href="/kitchen/login">Open Kitchen sign-in</a>}</p>}
  </form>;
}
