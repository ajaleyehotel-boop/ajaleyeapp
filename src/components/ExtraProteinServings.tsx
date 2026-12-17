"use client";

import { useRef, useState } from "react";
import { MenuQuantity } from "@/components/MenuQuantity";
import { money } from "@/components/StaffRedesignUI";
import { extraProteinPageSize } from "@/lib/guest-menu";

export function ExtraProteinServings<T extends { id: string; name: string; priceMinor: number }>({
  products, quantity, onAdd, disabled = false,
}: {
  products: T[]; quantity: (product: T) => number; onAdd: (product: T, count: number) => void; disabled?: boolean;
}) {
  const [index, setIndex] = useState(0);
  const touch = useRef<{ x: number; y: number } | null>(null);
  if (!products.length) return null;
  const pageCount = Math.ceil(products.length / extraProteinPageSize);
  const page = Math.min(index, pageCount - 1);
  function turn(step: number) { setIndex(Math.max(0, Math.min(page + step, pageCount - 1))); }
  return <details className="r7-note-label">
    <summary>Extra protein servings</summary>
    <div onTouchStart={event => {
      const start = event.touches[0];
      touch.current = start ? { x: start.clientX, y: start.clientY } : null;
    }} onTouchCancel={() => { touch.current = null; }} onTouchEnd={event => {
      const start = touch.current;
      touch.current = null;
      const end = event.changedTouches[0];
      if (!start || !end) return;
      const dx = end.clientX - start.x;
      if (Math.abs(dx) > 55 && Math.abs(dx) > 1.4 * Math.abs(end.clientY - start.y)) turn(dx < 0 ? 1 : -1);
    }}>
      {products.slice(page * extraProteinPageSize, (page + 1) * extraProteinPageSize).map(product => (
        <div className="r7-summary-row" key={product.id}>
          <span>{product.name} · {money(product.priceMinor)} each{quantity(product) > 0 && <small>{quantity(product)} selected</small>}</span>
          <MenuQuantity name={product.name} maximum={99 - quantity(product)} disabled={disabled} onAdd={count => onAdd(product, count)}/>
        </div>
      ))}
    </div>
    {pageCount > 1 && <nav className="r7-menu-pagination" aria-label="Extra protein pages">
      <button type="button" disabled={page === 0} onClick={() => turn(-1)}>Previous</button>
      <span role="status">Page {page + 1} of {pageCount}</span>
      <button type="button" disabled={page + 1 === pageCount} onClick={() => turn(1)}>Next</button>
    </nav>}
  </details>;
}
