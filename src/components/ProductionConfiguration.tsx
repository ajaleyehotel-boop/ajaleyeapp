"use client";

import { useEffect, useRef, useState, type TouchEvent } from "react";

type Product = { id: string; name: string; category: string; productionClass: "FOOD" | "DRINK" | null };
const pageSize = 5;

export function ProductionConfiguration() {
  const [products, setProducts] = useState<Product[]>([]);
  const [message, setMessage] = useState("");
  const [requestedPage, setPage] = useState(0);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const lastPage = Math.max(0, Math.ceil(products.length / pageSize) - 1);
  const page = Math.min(requestedPage, lastPage);
  const first = page * pageSize;
  const visible = products.slice(first, first + pageSize);

  async function load() {
    const response = await fetch("/api/owner/production-config", { cache: "no-store" });
    if (response.ok) setProducts((await response.json()).products);
  }

  useEffect(() => {
    let active = true;
    void fetch("/api/owner/production-config", { cache: "no-store" })
      .then(response => response.ok ? response.json() : null)
      .then(body => { if (active && body) setProducts(body.products); });
    return () => { active = false; };
  }, []);

  async function update(productId: string, productionClass: "FOOD" | "DRINK") {
    const response = await fetch("/api/owner/production-config", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ productId, productionClass }),
    });
    setMessage(response.ok ? "Production configuration saved." : "Configuration could not be saved.");
    if (response.ok) await load();
  }

  function move(direction: number) {
    setPage(current => Math.max(0, Math.min(lastPage, Math.min(current, lastPage) + direction)));
  }

  function startSwipe(event: TouchEvent) {
    const touch = event.touches[0];
    touchStart.current = event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY } : null;
  }

  function endSwipe(event: TouchEvent) {
    const start = touchStart.current;
    const end = event.changedTouches[0];
    touchStart.current = null;
    if (!start || !end) return;
    const dx = end.clientX - start.x;
    const dy = end.clientY - start.y;
    if (Math.abs(dx) >= 45 && Math.abs(dx) > 1.5 * Math.abs(dy)) move(dx < 0 ? 1 : -1);
  }

  return <section className="stock-panel current-stock">
    <header><div><h2>Production routing configuration</h2></div>
      <span>{products.filter(product => !product.productionClass).length} require configuration</span>
    </header>
    <p>Food routes to Kitchen. Drinks route to the selected Indoor Bar or Lounge destination.</p>
    <div className="production-routing-pages" onTouchStart={startSwipe} onTouchEnd={endSwipe}
      onTouchCancel={() => { touchStart.current = null; }}>
      <div className="table-scroll"><table>
        <thead><tr><th>Item</th><th>Category</th><th>Production class</th></tr></thead>
        <tbody>{visible.map(product => <tr key={product.id}>
          <td><b>{product.name}</b></td>
          <td>{product.category}</td>
          <td><select aria-label={`${product.name} production class`} value={product.productionClass ?? ""}
            onChange={event => void update(product.id, event.target.value as "FOOD" | "DRINK")}>
            <option value="" disabled>Needs configuration</option>
            <option value="FOOD">Food - Kitchen</option>
            <option value="DRINK">Drink - service bar</option>
          </select></td>
        </tr>)}</tbody>
      </table></div>
      {lastPage > 0 && <nav className="production-routing-pager" aria-label="Production routing pages">
        <button type="button" disabled={page === 0} onClick={() => move(-1)}>Previous</button>
        <span role="status">{first + 1}–{first + visible.length} of {products.length}</span>
        <button type="button" disabled={page === lastPage} onClick={() => move(1)}>Next</button>
      </nav>}
    </div>
    {message && <p role="status">{message}</p>}
  </section>;
}
