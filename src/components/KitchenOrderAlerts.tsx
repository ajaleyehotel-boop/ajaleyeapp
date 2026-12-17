"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { OrderAlertSound } from "@/components/OrderAlertSound";

type Alert = { id: string; reference: string; wholeOrder: boolean };
const endpoint = "/api/kitchen/cancellation-alerts";

export function KitchenOrderAlerts({ incomingIds }: { incomingIds: string[] }) {
  const router = useRouter();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [saving, setSaving] = useState<string>();
  const [error, setError] = useState("");
  const latestRequest = useRef(0);
  const seen = useRef(new Set<string>());

  const refresh = useCallback(async () => {
    const request = ++latestRequest.current;
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      if (!response.ok) return;
      const { alerts: current } = await response.json() as { alerts: Alert[] };
      if (request !== latestRequest.current) return;
      setAlerts(current);
      const hasNew = current.some(alert => !seen.current.has(alert.id));
      current.forEach(alert => seen.current.add(alert.id));
      if (hasNew) router.refresh();
    } catch {
      // Keep outstanding alerts visible and retry on the next poll.
    }
  }, [router]);

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => void refresh(), 5000);
    return () => {
      window.clearInterval(interval);
      latestRequest.current++;
    };
  }, [refresh]);

  async function acknowledge(id: string) {
    setSaving(id);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!response.ok) throw new Error();
      latestRequest.current++;
      setAlerts(current => current.filter(alert => alert.id !== id));
      void refresh();
    } catch {
      setError("The acknowledgement could not be saved. Try again.");
    } finally {
      setSaving(undefined);
    }
  }

  const hasCancellations = alerts.length > 0;
  return <>
    <OrderAlertSound
      pending={hasCancellations ? alerts.length : incomingIds.length}
      pendingKey={(hasCancellations ? alerts.map(alert => alert.id) : [...incomingIds]).sort().join(",")}
      label={hasCancellations ? "awaiting cancellation acknowledgement" : "awaiting Kitchen acceptance"}
      announcement={hasCancellations ? "An order has been cancelled" : "Incoming order"}
      announcementAudio={hasCancellations ? "/order-cancelled.wav" : "/incoming-order.wav"}
      priorityPending
    />
    {hasCancellations && <section className="r7-notice" aria-label="Kitchen cancellation alerts">
      <h3>Kitchen cancellations</h3>
      <ul>{alerts.map(alert => <li key={alert.id}>
        <strong>{alert.reference}</strong> · {alert.wholeOrder ? "Order cancelled" : "Food item cancelled"}{" "}
        <button type="button" disabled={Boolean(saving)} onClick={() => void acknowledge(alert.id)}>
          {saving === alert.id ? "Saving…" : "Acknowledge"}
        </button>
      </li>)}</ul>
      {error && <p role="status">{error}</p>}
    </section>}
  </>;
}
