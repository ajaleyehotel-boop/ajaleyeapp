import { ShieldCheck } from "lucide-react";

const naira = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 2 });

function label(key: string) {
  const words = key.replace(/Minor$/, "").replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function flatten(value: unknown, path: string[] = []): [string, string][] {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return Object.entries(value).flatMap(([key, entry]) => flatten(entry, [...path, key]));
  }
  const key = path.at(-1) ?? "";
  const rate = path[0] === "ratesMinor" && path.length === 2;
  const title = rate ? `${key} nightly rate` : path.map(label).join(" / ") || "Value";
  const format = (entry: unknown): string => {
    if (entry === null || entry === undefined) return "—";
    if (typeof entry === "boolean") return entry ? "Yes" : "No";
    if (Array.isArray(entry)) return entry.map(format).join(", ") || "—";
    if (typeof entry === "object") return flatten(entry).map(([name, text]) => `${name} ${text}`).join(", ");
    if ((rate || key.endsWith("Minor")) && /^-?\d+(\.\d+)?$/.test(String(entry))) return naira.format(Number(entry) / 100);
    return String(entry);
  };
  return value === undefined || (!path.length && value === null) ? [] : [[title, format(value)]];
}

export function AuditChangeDetails({ before, after }: { before: unknown; after: unknown }) {
  const previous = new Map(flatten(before));
  const saved = new Map(flatten(after));
  const fields = [...new Set([...previous.keys(), ...saved.keys()])];
  if (!fields.length) return null;
  return <article className="audit-panel audit-change-summary">
    <header><ShieldCheck/><h2>Recorded Changes</h2></header>
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Recorded Changes table">
      <table className="audit-transposed-table">
      <thead><tr><th scope="col">Value</th>{fields.map(field => <th scope="col" key={field}>{field}</th>)}</tr></thead>
      <tbody>
        {previous.size>0&&<tr><th scope="row">Previous</th>{fields.map(field => <td key={field}>{previous.get(field) ?? "—"}</td>)}</tr>}
        {saved.size>0&&<tr><th scope="row">Saved</th>{fields.map(field => <td key={field}>{saved.get(field) ?? "—"}</td>)}</tr>}
      </tbody>
    </table></div>
  </article>;
}
