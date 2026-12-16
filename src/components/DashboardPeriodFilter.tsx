"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { salesPeriod, salesPeriods } from "@/lib/sales-periods";

export function DashboardPeriodFilter({ range, outletFilter, pathname }: {
  range: string;
  pathname?: string;
  outletFilter?: { value: string; options: readonly (readonly [string, string])[] };
}) {
  const router = useRouter();
  const [selected, setSelected] = useState(range);
  const [outlet, setOutlet] = useState(outletFilter?.value);
  const [pending, startTransition] = useTransition();
  const action = pathname ?? (outletFilter ? "/owner/pos" : "/owner/dashboard");

  return <form className="dashboard-period-filter" action={action} method="get"
    onSubmit={event => {
      event.preventDefault();
      if ((selected === range && outlet === outletFilter?.value) || pending) return;
      const query = new URLSearchParams({ range: selected });
      if (outlet) query.set("outlet", outlet);
      startTransition(() => router.push(`${action}?${query}`, { scroll: false }));
    }}>
    <label htmlFor="dashboard-period">Sales period</label>
    <select id="dashboard-period" name="range" value={selected} disabled={pending}
      onChange={event => setSelected(event.target.value)}>
      {salesPeriods.map(period => <option key={period.key} value={period.key}>{period.label}</option>)}
    </select>
    {outletFilter && <label className="sales-outlet-select">
      Outlet
      <select name="outlet" value={outlet} disabled={pending}
        onChange={event => setOutlet(event.target.value)}>
        {outletFilter.options.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>}
    <button type="submit" disabled={pending}>{pending ? "Loading…" : "Apply"}</button>
    <span role="status">{pending ? `Loading sales for ${salesPeriod(selected).label}…` : ""}</span>
  </form>;
}
