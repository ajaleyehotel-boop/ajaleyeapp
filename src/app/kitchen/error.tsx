"use client";

export default function KitchenConnectionError({ reset }: { reset: () => void }) {
  return <main className="login-page">
    <section className="login-panel">
      <h1>Kitchen Station unavailable</h1>
      <p>The station couldn’t load its session or tickets. Try again to reconnect.</p>
      <button className="gold-button" onClick={reset}>Try again</button>
    </section>
  </main>;
}
