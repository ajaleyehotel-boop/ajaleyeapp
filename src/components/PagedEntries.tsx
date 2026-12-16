"use client";

import { useRef, useState, type ReactNode, type TouchEvent } from "react";
import styles from "./StaffOwnerOversight.module.css";

const pageSize = 5;

export function PagedEntries({ entries, label, headings, listClassName = styles.activity }: {
  entries: ReactNode[]; label: string; headings?: string[]; listClassName?: string;
}) {
  const [requestedPage, setPage] = useState(0);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const lastPage = Math.ceil(entries.length / pageSize) - 1;
  const page = Math.min(requestedPage, Math.max(0, lastPage));
  const first = page * pageSize;
  const move = (direction: number) => setPage(Math.max(0, Math.min(lastPage, page + direction)));

  const gestures = {
    onTouchStart(event: TouchEvent) {
      const touch = event.touches[0];
      touchStart.current = event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY } : null;
    },
    onTouchCancel() { touchStart.current = null; },
    onTouchEnd(event: TouchEvent) {
      const start = touchStart.current;
      const end = event.changedTouches[0];
      touchStart.current = null;
      if (!start || !end) return;
      const dx = end.clientX - start.x;
      const dy = end.clientY - start.y;
      if (Math.abs(dx) >= 45 && Math.abs(dx) > 1.5 * Math.abs(dy)) move(dx < 0 ? 1 : -1);
    },
  };

  const visible = entries.slice(first, first + pageSize);
  return <>
    {headings ? <div className="table-scroll"><table>
      <thead><tr>{headings.map(heading => <th scope="col" key={heading}>{heading}</th>)}</tr></thead>
      <tbody>{visible}</tbody>
    </table></div> : <ul className={`${styles.swipeList} ${listClassName}`} {...gestures}>{visible}</ul>}
    {lastPage > 0 && <nav className={`${styles.activityPager} ${styles.swipeList}`} aria-label={label} {...gestures}>
      <button type="button" disabled={page === 0} onClick={() => move(-1)}>Previous</button>
      <span role="status">{first + 1}–{Math.min(first + pageSize, entries.length)} of {entries.length}</span>
      <button type="button" disabled={page === lastPage} onClick={() => move(1)}>Next</button>
    </nav>}
  </>;
}
