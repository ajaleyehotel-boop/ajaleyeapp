"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

export function OwnerConnectionRetry() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return <main className="login-page">
    <section className="login-panel">
      <h1>Couldn’t verify your session</h1>
      <p>The portal couldn’t reach the account database. Try again to continue.</p>
      <button className="gold-button" disabled={pending} onClick={() => startTransition(() => router.refresh())}>
        {pending ? "Reconnecting…" : "Try again"}
      </button>
    </section>
  </main>;
}
