"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function EmployeeAccessActions({ userId, name, pinConfigured, active = true, directoryRole }: { userId: string; name: string; pinConfigured: boolean; active?: boolean; directoryRole?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [revoked, setRevoked] = useState(false);

  async function action(method: "PATCH" | "DELETE") {
    if (method === "DELETE" && !window.confirm(`Delete the account for ${name}? This removes their login access. Past activity will remain in the records.`)) return;
    setBusy(true);
    setMessage("");
    try {
      const directoryDelete = directoryRole && method === "DELETE";
      const response = await fetch(directoryDelete ? "/api/owner/login-accounts" : "/api/staff-administration", {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(directoryDelete ? { directoryUserId: userId } : { userId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (method === "DELETE") { setRevoked(true); router.refresh(); }
      setMessage(result.message);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The request could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="employee-access-actions">
    {!revoked && <>
      {active && (!directoryRole || directoryRole === "STAFF") && !pinConfigured && <button type="button" disabled={busy} onClick={() => void action("PATCH")}>Send PIN Setup</button>}
      <button type="button" disabled={busy} onClick={() => void action("DELETE")}>{directoryRole === "OWNER" ? "Delete Owner ID" : directoryRole === "MANAGER" ? "Delete Manager" : "Delete Staff"}</button>
    </>}
    {message && <p role="status">{message}</p>}
  </div>;
}
