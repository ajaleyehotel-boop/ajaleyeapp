"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { OrderAlertSound } from "@/components/OrderAlertSound";

export function StaffFoodReadyAlert() {
  const path = usePathname();
  const signedInPage = Boolean(path && !path.endsWith("/login") && !path.endsWith("/pin-reset"));
  const [ready, setReady] = useState(0);

  useEffect(() => {
    if (!signedInPage) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;

    async function refresh() {
      try {
        if (navigator.onLine) {
          const response = await fetch("/api/staff/ready-food", { cache: "no-store", signal: controller.signal });
          if (controller.signal.aborted) return;
          if (response.ok) {
            const data = await response.json();
            if (!controller.signal.aborted) setReady(data.ready);
          } else if (response.status === 403) setReady(0);
        }
      } catch {
        // Retain active alerts until the server confirms that service is complete.
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 5000);
      }
    }

    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [signedInPage]);

  if (!signedInPage) return null;
  return <OrderAlertSound pending={0} label="" ready={ready} priorityReady/>;
}
