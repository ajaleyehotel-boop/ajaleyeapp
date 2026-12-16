"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function DeleteStockItem({ id, name, label = "Delete stock item", onDeleted }: { id: string; name: string; label?: string; onDeleted?: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const reason = new FormData(event.currentTarget).get("reason");
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/management/stock-entry", {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, reason }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setOpen(false);
      onDeleted?.();
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not delete this stock item.");
    } finally {
      setBusy(false);
    }
  }

  return open ? <form className="stock-item-delete" onSubmit={remove}>
    <label>Reason for removing {name}<input name="reason" autoFocus required minLength={2} maxLength={160}/></label>
    <button type="submit" disabled={busy}>Confirm deletion</button>
    <button type="button" disabled={busy} onClick={() => { setOpen(false); setMessage(""); }}>Cancel</button>
    {message && <p role="alert">{message}</p>}
  </form> : <button type="button" className="stock-remove-button" onClick={() => setOpen(true)} aria-label={`${label} ${name}`}>{label}</button>;
}
