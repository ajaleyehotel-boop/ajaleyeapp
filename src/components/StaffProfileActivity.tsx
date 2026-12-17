"use client";

import { useRef, useState } from "react";
import { Empty, Panel } from "@/components/StaffRedesignUI";
import { day } from "@/components/StaffRemainingShared";
import { profileActivityFilters, type ProfileActivityRow } from "@/lib/staff-profile-activity";
import "@/app/staff/profile-activity.css";

const pageSize = 5;
const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit" });

export function StaffProfileActivity({ rows }: { rows: ProfileActivityRow[] }) {
  const [filter, setFilter] = useState<typeof profileActivityFilters[number]>("All activity");
  const [page, setPage] = useState(0);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const visible = filter === "All activity" ? rows : rows.filter(row => row.category === filter);
  const lastPage = Math.max(0, Math.ceil(visible.length / pageSize) - 1);
  const currentPage = Math.min(page, lastPage);
  const start = currentPage * pageSize;

  function turn(step: number) {
    setPage(Math.min(lastPage, Math.max(0, currentPage + step)));
  }

  return <Panel title="Your Recorded Activity" action={<label>Activity type <select value={filter} onChange={event => {
    setFilter(event.target.value as typeof filter);
    setPage(0);
  }}>{profileActivityFilters.map(value => <option key={value}>{value}</option>)}</select></label>}>
    {visible.length ? <>
      <div className="r7-table-wrap profile-activity-scroll" tabIndex={0} aria-label="Scrollable recorded activity">
        <table>
          <thead><tr>{["Date", "Time (WAT)", "Activity", "Order / Record", "Receipt", "Result"].map(title => <th scope="col" key={title}>{title}</th>)}</tr></thead>
          <tbody>{visible.slice(start, start + pageSize).map(row => <tr key={row.id}>
            <td>{day(row.at)}</td><td>{clock.format(new Date(row.at))}</td><td>{row.activity}</td>
            <td>{row.reference ?? "—"}</td><td>{row.receipt ?? "—"}</td><td>{row.result}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {lastPage > 0 && <nav className="orders-pagination profile-activity-pager" aria-label="Activity pages"
        onTouchStart={event => {
          const first = event.touches[0];
          touch.current = event.touches.length === 1 && first ? { x: first.clientX, y: first.clientY } : null;
        }}
        onTouchCancel={() => { touch.current = null; }}
        onTouchEnd={event => {
          const begin = touch.current;
          touch.current = null;
          const end = event.changedTouches[0];
          if (!begin || !end) return;
          const dx = end.clientX - begin.x;
          if (Math.abs(dx) > 50 && Math.abs(dx) > 1.4 * Math.abs(end.clientY - begin.y)) turn(dx < 0 ? 1 : -1);
        }}>
        <button type="button" disabled={currentPage === 0} onClick={() => turn(-1)}>Previous</button>
        <span role="status">{start + 1}–{Math.min(start + pageSize, visible.length)} of {visible.length}</span>
        <button type="button" disabled={currentPage === lastPage} onClick={() => turn(1)}>Next</button>
      </nav>}
    </> : <Empty title={rows.length ? "No activity matches this filter" : "No recorded activity"}/>}
  </Panel>;
}
