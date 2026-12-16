"use client";



import { useEffect, useRef, useState, type FormEvent } from "react";

import { useRouter } from "next/navigation";

import { assetConditions, assetLocations, assetLocationLabel, type AssetEntry, type AssetHistory } from "@/lib/asset-register";

import styles from "./AssetRegister.module.css";



type Editor = { action: "ADD" } | { action: "COUNT" | "MOVE" | "DELETE"; entry: AssetEntry };

const date = new Intl.DateTimeFormat("en-NG", {

  day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos",

});

const unique = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));



export function AssetRegister({ entries }: { entries: AssetEntry[] }) {

  const router = useRouter();

  const [query, setQuery] = useState("");
  const [showDeleted, setShowDeleted] = useState(false);

  const [location, setLocation] = useState("");

  const [category, setCategory] = useState("");

  const [condition, setCondition] = useState("");

  const [editor, setEditor] = useState<Editor | null>(null);

  const [history, setHistory] = useState<{ asset: string; rows: AssetHistory[] } | null>(null);

  const [requestId, setRequestId] = useState("");

  const [busy, setBusy] = useState(false);

  const [message, setMessage] = useState("");

  const [error, setError] = useState("");

  const activePanel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (editor || history) activePanel.current?.focus();
  }, [editor, history]);
  const places = unique([...assetLocations, ...entries.map(entry => assetLocationLabel(entry.location))]);

  const assetNames = unique(["Bedsheets", "Tables", "Chairs", ...entries.filter(entry => !entry.asset.archivedAt).map(entry => entry.asset.name)]);
  const categories = unique(entries.flatMap(entry => entry.asset.category ? [entry.asset.category] : []));

  const filtered = entries.filter(entry => {

    const searchable = [entry.asset.name, entry.asset.tag, assetLocationLabel(entry.location)].join(" ").toLowerCase();

    return Boolean(entry.asset.archivedAt) === showDeleted && searchable.includes(query.trim().toLowerCase()) && (!location || assetLocationLabel(entry.location) === location)

      && (!category || entry.asset.category === category) && (!condition || entry.condition === condition);

  });



  function open(next: Editor) {

    setHistory(null);

    setEditor(next);

    setRequestId(crypto.randomUUID());

    setError("");

    setMessage("");

  }



  async function save(event: FormEvent<HTMLFormElement>) {

    event.preventDefault();

    if (!editor || busy) return;

    const fields = Object.fromEntries(new FormData(event.currentTarget));

    const source = editor.action === "ADD" ? {} : { entryId: editor.entry.id, version: editor.entry.version, expectedNotes: editor.entry.asset.notes };
    if (editor.action !== "ADD" && String(fields.notes).trim() === (editor.entry.asset.notes ?? "")) delete fields.notes;

    setBusy(true);

    setError("");

    try {

      const response = await fetch("/api/owner/assets", {

        method: "POST", headers: { "Content-Type": "application/json" },

        body: JSON.stringify({ ...fields, ...source, requestId, action: editor.action, quantity: Number(fields.quantity) }),

      });

      const result = await response.json();

      if (!response.ok) throw new Error(result.error);

      setEditor(null);

      setMessage("Asset register updated.");

      router.refresh();

    } catch (failure) {

      setError(failure instanceof Error ? failure.message : "The change could not be saved.");

    } finally {

      setBusy(false);

    }

  }



  async function viewHistory(entry: AssetEntry) {

    setBusy(true);

    setEditor(null);

    setHistory(null);

    setError("");

    setMessage("");

    try {

      const response = await fetch(`/api/owner/assets?assetId=${encodeURIComponent(entry.assetId)}`);

      const result = await response.json();

      if (!response.ok) throw new Error(result.error);

      setHistory({ asset: entry.asset.name, rows: result });

    } catch (failure) {

      setError(failure instanceof Error ? failure.message : "History could not be loaded.");

    } finally {

      setBusy(false);

    }

  }



  const selected = editor && editor.action !== "ADD" ? editor.entry : null;



  return <main className={styles.page}>

    <header className={styles.heading}>

      <div><h1>Asset Register</h1><p>Record property items, their condition and where they are kept.</p></div>

      <button className={styles.primary} type="button" disabled={busy} onClick={() => open({ action: "ADD" })}>Add asset</button>

    </header>

    {message && <p role="status">{message}</p>}

    {error && <p className={styles.error} role="alert">{error}</p>}

    {editor && <section ref={activePanel} tabIndex={-1} className={styles.panel} aria-label="Asset editor">

      <h2>{editor.action === "ADD" ? "Add asset" : editor.action === "COUNT" ? "Update count" : editor.action === "DELETE" ? "Delete asset" : "Transfer or change condition"}</h2>

      {selected && <p>{selected.asset.name} · {assetLocationLabel(selected.location)} · {selected.condition} · {selected.quantity} {selected.asset.unit}</p>}

      <form key={requestId} className={styles.form} onSubmit={save}>

        {editor.action === "ADD" && <>

          <label>Asset name<input name="name" list="asset-names" placeholder="Choose or type an asset name" required maxLength={120}/></label>
          <datalist id="asset-names">{assetNames.map(name => <option key={name} value={name}/>)}</datalist>

          <label>Category<input name="category" list="asset-categories" maxLength={80}/></label>

          <label>Unit of measure<input name="unit" list="asset-units" defaultValue="Pieces" required maxLength={40}/></label>

          <label>Asset tag or serial number<input name="tag" maxLength={80}/></label>

          <datalist id="asset-categories">{categories.map(value => <option key={value} value={value}/>)}</datalist>

          <datalist id="asset-units">{["Pieces", "Sets", "Pairs"].map(value => <option key={value} value={value}/>)}</datalist>

        </>}

        {editor.action === "DELETE" && <p>Remove this asset from the register at every location. Its history will be available under Deleted assets.</p>}
        {(editor.action === "ADD" || editor.action === "MOVE") && <>

          <label>{editor.action === "MOVE" ? "Destination" : "Location"}<input name="location" list="asset-places" defaultValue={selected ? assetLocationLabel(selected.location) : undefined} required maxLength={120}/></label>

          <datalist id="asset-places">{places.map(value => <option key={value} value={value}/>)}</datalist>

          <label>Condition<select name="condition" defaultValue={selected?.condition ?? "Usable"}>

            {assetConditions.map(value => <option key={value}>{value}</option>)}

          </select></label>

        </>}

        {editor.action !== "DELETE" && <><label>{editor.action === "COUNT" ? "New count" : "Quantity"}<input type="number" name="quantity" min={editor.action === "COUNT" ? 0 : 1}

          max={editor.action === "MOVE" ? selected?.quantity : 1_000_000} step="1" required

          defaultValue={editor.action === "COUNT" ? selected?.quantity : 1}/></label>

        <label>Notes<input name="notes" defaultValue={selected?.asset.notes ?? ""} maxLength={500}/></label></>}
        {editor.action !== "ADD" && <label>Reason<input name="reason" required minLength={3} maxLength={500}
          placeholder={editor.action === "COUNT" ? "e.g. Physical count or clarified notes" : editor.action === "DELETE" ? "e.g. Asset retired" : "e.g. Moved to hall or sent for repair"}/></label>}

        <div className={styles.buttons}>

          <button type="button" disabled={busy} onClick={() => { setEditor(null); setError(""); }}>Cancel</button>

          <button className={styles.primary} disabled={busy}>{busy ? "Saving..." : editor.action === "DELETE" ? "Delete asset" : "Save"}</button>

        </div>

      </form>

    </section>}

    {history && <section ref={activePanel} tabIndex={-1} className={styles.panel} aria-label="Asset history">

      <div className={styles.heading}><h2>History · {history.asset}</h2><button type="button" onClick={() => setHistory(null)}>Close history</button></div>

      <div className={styles.scroll}><table>

        <thead><tr><th>Date and time (WAT)</th><th>Recorded by</th><th>Change</th><th>Quantity</th><th>Reason</th></tr></thead>

        <tbody>{history.rows.map(row => <tr key={row.id}>

          <td>{date.format(new Date(row.createdAt))}</td><td>{row.actorName}</td>

          <td>{row.kind === "MOVE"

            ? `${row.fromLocation} (${row.fromCondition}) to ${row.toLocation} (${row.toCondition})`

            : `${row.kind === "DELETE" ? "Deleted from register at" : row.kind === "ADD" ? "Added at" : row.kind === "NOTES" ? "Notes updated at" : "Count updated at"} ${row.toLocation} (${row.toCondition})`}</td>

          <td>{row.kind === "COUNT" ? `${row.beforeCount} to ${row.afterCount}` : ["NOTES", "DELETE"].includes(row.kind) ? "—" : row.quantity}</td>

          <td>{row.reason || "—"}</td>

        </tr>)}</tbody>

      </table></div>

    </section>}

    <section className={styles.panel} aria-label="Registered assets">
      <button type="button" onClick={() => setShowDeleted(!showDeleted)}>{showDeleted ? "Show active assets" : "Show deleted assets"}</button>

      <div className={styles.form}>

        <label>Search assets<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Name, tag or location"/></label>

        <label>Location<select value={location} onChange={event => setLocation(event.target.value)}>

          <option value="">All locations</option>{places.map(value => <option key={value}>{value}</option>)}

        </select></label>

        <label>Category<select value={category} onChange={event => setCategory(event.target.value)}>

          <option value="">All categories</option>{categories.map(value => <option key={value}>{value}</option>)}

        </select></label>

        <label>Condition<select value={condition} onChange={event => setCondition(event.target.value)}>

          <option value="">All conditions</option>{assetConditions.map(value => <option key={value}>{value}</option>)}

        </select></label>

      </div>

      <div className={styles.scroll}><table>

        <thead><tr><th>Asset</th><th>Category</th><th>Location</th><th>Quantity</th><th>Condition</th><th>Actions</th></tr></thead>

        <tbody>{filtered.map(entry => <tr key={entry.id}>

          <td><strong>{entry.asset.name}</strong>{entry.asset.tag && <small>{entry.asset.tag}</small>}{entry.asset.notes && <small>{entry.asset.notes}</small>}</td>

          <td>{entry.asset.category || "—"}</td><td>{assetLocationLabel(entry.location)}</td><td>{entry.quantity} {entry.asset.unit}</td><td>{entry.condition}</td>

          <td><div className={styles.buttons}>

            {!entry.asset.archivedAt && <><button type="button" disabled={busy} onClick={() => open({ action: "COUNT", entry })}>Update count</button>

            <button type="button" disabled={busy || !entry.quantity} onClick={() => open({ action: "MOVE", entry })}>Transfer</button>
            <button type="button" disabled={busy} onClick={() => open({ action: "DELETE", entry })}>Delete asset</button></>}

            <button type="button" disabled={busy} onClick={() => void viewHistory(entry)}>History</button>

          </div></td>

        </tr>)}

        {!filtered.length && <tr><td colSpan={6}>{entries.length ? "No assets match these filters." : "No assets recorded yet."}</td></tr>}</tbody>

      </table></div>

    </section>

  </main>;

}

