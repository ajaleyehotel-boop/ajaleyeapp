"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { UserPlus } from "lucide-react";
import { staffIdBaseFromName } from "@/lib/staff-administration-policy";

type Data = { outlets: { id: string; name: string; type: string }[]; duties: { id: string; label: string }[] };

export function StaffAdministration() {
  const router = useRouter();
  const [data, setData] = useState<Data>({ outlets: [], duties: [] });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  useEffect(() => { void fetch("/api/staff-administration", { cache: "no-store" }).then(async response => ({ ok: response.ok, data: await response.json() })).then(value => value.ok ? setData(value.data) : setMessage(value.data.error)); }, []);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    const form = event.currentTarget;
    const response = await fetch("/api/staff-administration", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.fromEntries(new FormData(form))) });
    const result = await response.json(); setMessage(response.ok ? result.message : result.error); if (response.ok) { form.reset(); setName(""); router.refresh(); } setBusy(false);
  }
  const staffId = staffIdBaseFromName(name);
  return <section id="staff-admin" className="staff-panel"><header><UserPlus/><span><h2>Register New Staff</h2><small>Create an operational identity. The employee privately sets a four-digit transaction PIN from email.</small></span></header>{message && <p className="r7-notice" role="status">{message}</p>}<form className="st8-form" onSubmit={event => void submit(event)}><div className="st8-form-grid"><label>Full name<input name="name" required minLength={2} maxLength={120} value={name} onChange={event => setName(event.target.value)}/></label><label>Generated Staff ID<input value={staffId} readOnly aria-describedby="staff-id-help" placeholder="Generated from the name"/><small id="staff-id-help">Uses letters from the employee’s name only, with no more than five characters. If that combination exists, another letters-only combination is assigned.</small></label><label>Staff email<input name="email" type="email" required maxLength={180} autoComplete="email"/></label><label>Primary service area<select name="outletId" required defaultValue=""><option value="">Select outlet</option>{data.outlets.map(outlet => <option key={outlet.id} value={outlet.id}>{outlet.name} · {outlet.type}</option>)}</select></label><label>Responsibility template<select name="duty" required>{data.duties.map(duty => <option key={duty.id} value={duty.id}>{duty.label}</option>)}</select></label></div><p className="st8-muted">No employee is signed in permanently. The staff member uses their private Staff ID and four-digit PIN afresh for every protected action.</p><button className="r7-gold" disabled={busy||staffId.length<2}>{busy ? "Registering…" : "Register Staff & Send PIN Setup"}</button></form></section>;
}
