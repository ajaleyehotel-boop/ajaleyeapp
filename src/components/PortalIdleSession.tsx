"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { endIdlePortalSession } from "@/app/actions/auth";

type Portal = "owner" | "manager" | "staff" | "kitchen" | "car-wash";
const idleLimit = 30 * 60 * 1000;
const activityEvents = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
const activityKey = (portal: string) => `ajaleye-${portal}-last-activity`;

export function ResetPortalIdleSessionAtLogin() {
  const path = usePathname();
  useEffect(() => {
    const login = /^\/(owner|manager|staff|kitchen|car-wash)\/login\/?$/.exec(path);
    if (login) {
      try { window.sessionStorage.removeItem(activityKey(login[1])); } catch {}
    }
  }, [path]);
  return null;
}

export function PortalIdleSession({ portal, children }: { portal: Portal; children: ReactNode }) {
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    let lastActivity = Date.now();
    const key = activityKey(portal);
    try {
      const previous = Number(window.sessionStorage.getItem(key));
      if (previous > 0 && previous <= lastActivity) lastActivity = previous;
      else window.sessionStorage.setItem(key, String(lastActivity));
    } catch {}
    let expiryTimer: number | undefined;
    let retryTimer: number | undefined;
    let ending = false;
    let disposed = false;
    let signingOut = false;
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(`ajaleye-${portal}-idle`);

    async function signOut() {
      if (disposed || signingOut) return;
      signingOut = true;
      window.clearTimeout(retryTimer);
      try {
        await endIdlePortalSession(portal);
        if (!disposed) window.location.replace(`/${portal}/login`);
      } catch {
        signingOut = false;
        if (!disposed) retryTimer = window.setTimeout(() => void signOut(), 5000);
      }
    }

    function expire(notifyTabs: boolean) {
      if (ending) return;
      ending = true;
      window.clearTimeout(expiryTimer);
      if (notifyTabs) channel?.postMessage("sign-out");
      setExpired(true);
      void signOut();
    }

    function check() {
      if (ending) return;
      window.clearTimeout(expiryTimer);
      const remaining = idleLimit - (Date.now() - lastActivity);
      if (remaining <= 0) expire(true);
      else expiryTimer = window.setTimeout(check, remaining);
    }

    function activity(event: Event) {
      if (!event.isTrusted || document.visibilityState === "hidden") return;
      const now = Date.now();
      if (ending || now - lastActivity >= idleLimit) {
        event.stopImmediatePropagation();
        expire(true);
        return;
      }
      lastActivity = now;
      try { window.sessionStorage.setItem(key, String(now)); } catch {}
      channel?.postMessage(now);
      check();
    }

    function receive(event: MessageEvent<unknown>) {
      if (event.data === "sign-out") expire(false);
      else if (typeof event.data === "number" && event.data > lastActivity && event.data <= Date.now()) {
        lastActivity = event.data;
        try { window.sessionStorage.setItem(key, String(lastActivity)); } catch {}
        check();
      }
    }

    function reconnect() {
      if (ending) void signOut();
      else check();
    }

    channel?.addEventListener("message", receive);
    for (const event of activityEvents) window.addEventListener(event, activity, { passive: true, capture: true });
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    window.addEventListener("online", reconnect);
    check();
    return () => {
      disposed = true;
      window.clearTimeout(expiryTimer);
      window.clearTimeout(retryTimer);
      channel?.close();
      for (const event of activityEvents) window.removeEventListener(event, activity, true);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("online", reconnect);
    };
  }, [portal]);

  return expired ? <main style={{ padding: "2rem" }}><h1>Session timed out</h1><p role="status">Signing out after 30 minutes of inactivity.</p></main> : children;
}
