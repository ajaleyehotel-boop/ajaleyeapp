"use client";
import { barServiceLabel, isBarService } from "@/lib/service-location-label";
import { PersonNameInput } from "@/components/PersonNameInput";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { UserPlus } from "lucide-react";
import { dutyMatchesOutlet, staffIdBaseFromName, type AdminDuty } from "@/lib/staff-administration-policy";

type Data = { outlets: { id: string; name: string; type: string }[]; duties: { id: AdminDuty; label: string }[]; emailAvailable?: boolean };

type DutyAssignment = { key: number; outletIds: string[]; duty: AdminDuty | "" };
const emptyAssignment: DutyAssignment = { key: 0, outletIds: [], duty: "" };

export function StaffAdministration() {
  const router = useRouter();
  const [data, setData] = useState<Data>({ outlets: [], duties: [] });
  const [message, setMessage] = useState("");
  const [optionsStatus, setOptionsStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [assignments, setAssignments] = useState<DutyAssignment[]>([emptyAssignment]);
  const kitchen = assignments.some(assignment => assignment.duty === "KITCHEN");
  const assignmentCount = assignments.reduce((count, row) => count + row.outletIds.length, 0);
  const updateAssignment = (key: number, values: Partial<DutyAssignment>) => setAssignments(rows => rows.map(row => row.key === key ? { ...row, ...values } : row));
  const loadOptions = useCallback(() => {
    setOptionsStatus("loading");
    setMessage("");
    void fetch("/api/staff-administration", { cache: "no-store" })
      .then(async response => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        setData(result);
        setOptionsStatus("ready");
      })
      .catch(() => setOptionsStatus("failed"));
  }, []);
  useEffect(loadOptions, [loadOptions]);
  const canSave = !busy && optionsStatus === "ready" && staffIdBaseFromName(name).length >= 2
    && assignments.every(row => row.duty && row.outletIds.length);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setBusy(true); setMessage("");
    const form = event.currentTarget;
    try {
      const selected = assignments.flatMap(({ outletIds, duty }) => outletIds.map(outletId => ({ outletId, duty })));
      const response = await fetch("/api/staff-administration", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...Object.fromEntries(new FormData(form)), assignments: selected }) });
      const result = await response.json();
      setMessage(response.ok ? result.message : result.error);
      if (response.ok) { form.reset(); setName(""); setAssignments([emptyAssignment]); router.refresh(); }
    } catch {
      setMessage("Could not confirm whether the employee was saved. Check the staff directory before retrying.");
    } finally {
      setBusy(false);
    }
  }
  const staffId = staffIdBaseFromName(name);
  return <section id="staff-admin" className="staff-panel"><header><UserPlus/><span><h2>Register an Employee</h2><small>Assign one or more duties and their service areas. The employee uses a private four-digit PIN for staff actions.</small></span></header>{data.emailAvailable === false && <p role="status">Email delivery is unavailable. You can still save the employee and send PIN setup later.</p>}<form className="st8-form" onSubmit={event => void submit(event)}><div className="st8-form-grid"><label>Full name<PersonNameInput onNameChange={setName} name="name" required minLength={2} maxLength={120} value={name} onChange={event => setName(event.target.value)}/></label><label>Generated Staff ID<input value={staffId} readOnly aria-describedby="staff-id-help" placeholder="Generated from the name"/><small id="staff-id-help">Uses letters from the employee’s name only, with no more than five characters. If that combination exists, another letters-only combination is assigned.</small></label><label>Staff email<input name="email" type="email" required maxLength={180} autoComplete="off"/></label></div><fieldset><legend>Duties and service areas</legend>
  <p className="st8-muted">Tick every outlet that applies to each duty. Kitchen is a dedicated duty.</p>
  {optionsStatus === "loading" && <p role="status">Loading outlets and duties…</p>}
  {optionsStatus === "failed" && <p role="alert">Couldn’t load outlets and duties. <button type="button" onClick={loadOptions}>Try again</button></p>}
  {optionsStatus === "ready" && !data.outlets.length && <p role="status">No outlets are configured for this property.</p>}
  {optionsStatus === "ready" && data.outlets.length > 0 && assignments.map((assignment, index) => {
    const outlets = data.outlets.filter(outlet => !assignment.duty || dutyMatchesOutlet(assignment.duty, outlet.type));
    const bar = outlets.filter(outlet => isBarService(outlet.type));
    const outletGroups = outlets.filter(outlet => !isBarService(outlet.type)).map(outlet => ({ name: outlet.name, ids: [outlet.id] }));
    if (bar.length) outletGroups.push({ name: barServiceLabel, ids: bar.map(outlet => outlet.id) });
    return <div className="st8-form-grid" key={assignment.key}>
      <label>Duty {index + 1}<select required value={assignment.duty} disabled={busy}
        onChange={event => {
          const duty = event.target.value as AdminDuty | "";
          updateAssignment(assignment.key, { duty, outletIds: duty ? outlets.filter(outlet => assignment.outletIds.includes(outlet.id) && dutyMatchesOutlet(duty, outlet.type)).map(outlet => outlet.id) : [] });
        }}>
        <option value="">Select duty</option>
        {data.duties.filter(duty => duty.id !== "LOUNGE_POS" && data.outlets.some(outlet => dutyMatchesOutlet(duty.id, outlet.type))
          && (assignments.length === 1 || duty.id !== "KITCHEN")).map(duty => <option key={duty.id} value={duty.id}>{duty.label}</option>)}
      </select></label>
      <details open className="staff-outlet-picker">
        <summary>Outlets for duty {index + 1} ({outletGroups.filter(outlet => outlet.ids.every(id => assignment.outletIds.includes(id))).length} selected)</summary>
        {outletGroups.map(outlet => {
          const checked = outlet.ids.every(id => assignment.outletIds.includes(id));
          const missing = outlet.ids.filter(id => !assignment.outletIds.includes(id));
          return <label key={outlet.ids[0]}>
            <input type="checkbox" checked={checked} disabled={busy || (!checked && assignmentCount + missing.length > 24)}
              onChange={() => updateAssignment(assignment.key, { outletIds: checked ? assignment.outletIds.filter(id => !outlet.ids.includes(id)) : [...assignment.outletIds, ...missing] })}/>
            {outlet.name}
          </label>;
        })}
      </details>
      {assignments.length > 1 && <button type="button" disabled={busy} onClick={() => setAssignments(rows => rows.filter(row => row.key !== assignment.key))}>Remove duty {index + 1}</button>}
    </div>;
  })}
  <button type="button" disabled={busy || optionsStatus !== "ready" || !data.outlets.length || kitchen || assignments.length >= 24 || assignmentCount >= 24} onClick={() => setAssignments(rows => [
    ...rows, { ...emptyAssignment, key: Math.max(...rows.map(row => row.key)) + 1 },
  ])}>Add another duty</button>
</fieldset><p className="st8-muted">No employee is signed in permanently. The staff member uses their private Staff ID and four-digit PIN afresh for every protected action.</p><button type="submit" className="gold-button staff-register-submit" disabled={!canSave}>{busy ? "Saving employee…" : data.emailAvailable ? "Save Employee & Send PIN Setup" : "Save Employee"}</button>{message && <p role="status">{message}</p>}</form></section>;
}
