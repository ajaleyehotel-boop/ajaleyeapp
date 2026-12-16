"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef } from "react";

export function AuditActivityPager({ page, pages, previous, next }: {
  page: number; pages: number; previous?: string; next?: string;
}) {
  const router = useRouter();
  const start = useRef<{ x: number; y: number } | null>(null);
  return <footer className="audit-activity-pager" aria-label="Recorded activities pages"
    onTouchStart={event => {
      const touch = event.touches[0];
      start.current = event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY } : null;
    }}
    onTouchCancel={() => { start.current = null; }}
    onTouchEnd={event => {
      const origin = start.current;
      const touch = event.changedTouches[0];
      start.current = null;
      if (!origin || !touch) return;
      const dx = touch.clientX - origin.x;
      if (Math.abs(dx) < 45 || Math.abs(dx) <= 1.5 * Math.abs(touch.clientY - origin.y)) return;
      const href = dx < 0 ? next : previous;
      if (href) router.push(href, { scroll: false });
    }}>
    <span role="status">Page {page} of {pages}</span>
    <div>
      {previous && <Link href={previous} scroll={false}>Previous</Link>}
      {next && <Link href={next} scroll={false}>Next</Link>}
    </div>
  </footer>;
}
