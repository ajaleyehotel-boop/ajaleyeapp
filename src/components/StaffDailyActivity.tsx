"use client";

import { useEffect, useState } from "react";
import { Empty, Panel, money } from "@/components/StaffRedesignUI";
import { ServiceGate, stamp, useStaffService } from "@/components/StaffRemainingShared";

type DailyActivity = {
  staff: string;
  day: string;
  cashReceived: number;
  cashRefunded: number;
  cashToHandover: number;
  activity: { id: string; action: string; description: string; at: string }[];
};

export function StaffDailyActivity() {
  const session = useStaffService("PERSONAL");
  const token = session.proof?.token;
  const [record, setRecord] = useState<{ token: string; daily: DailyActivity } | null>(null);
  const daily = token && record?.token === token ? record.daily : null;

  useEffect(() => {
    if (!token) return;
    let current = true;
    const load = async () => {
      const result = await session.send({ action: "READ_DAILY_ACTIVITY" }, true, true);
      if (current && result?.daily) setRecord({ token, daily: result.daily });
    };
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) void load();
    }, 20000);
    return () => { current = false; clearInterval(timer); };
  }, [token]);

  return <div className="st8">
    <ServiceGate session={session} purpose="PERSONAL"/>
    <Panel title="Today’s Activity & Cash">
      {daily ? <>
        <p>{daily.staff} — {new Date(daily.day).toLocaleDateString("en-GB", { timeZone: "Africa/Lagos" })} WAT</p>
        <dl className="r7-facts">
          <dt>Cash received</dt><dd>{money(daily.cashReceived)}</dd>
          <dt>Cash refunds against your receipts</dt><dd>{money(daily.cashRefunded)}</dd>
          <dt>{daily.cashToHandover < 0 ? "Cash shortfall to review with manager" : "Cash to hand over to manager"}</dt>
          <dd><strong>{money(Math.abs(daily.cashToHandover))}</strong></dd>
        </dl>
        <h3>Recorded activity</h3>
        {daily.activity.length ? <div className="r7-timeline">{daily.activity.map(event => <div key={event.id}>
          <i/><time dateTime={event.at}>{stamp(event.at)}</time><span>{event.description}</span>
        </div>)}</div> : <Empty title="No activity recorded today"/>}
      </> : <Empty title={token ? "Loading today’s activity" : "Verify your staff PIN to see your activity and cash total"}/>}
    </Panel>
  </div>;
}
