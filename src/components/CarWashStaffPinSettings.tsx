"use client";

import { PersonNameInput } from "@/components/PersonNameInput";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { UserRoundCog } from "lucide-react";
import styles from "./CarWashPortal.module.css";

type Employee = { id: string; name: string; staffId: string };

export function CarWashStaffPinSettings({ portal }: { portal: "owner" | "manager" }) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean }>();
  const [staff, setStaff] = useState<Employee[]>();
  const [selectedId, setSelectedId] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const endpoint = `/api/car-wash/staff-pin?portal=${portal}`;
  const selected = staff?.find(employee => employee.id === selectedId);

  const loadStaff = useCallback(async (signal?: AbortSignal) => {
    setLoadError(false);
    try {
      const response = await fetch(endpoint, { signal });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (!signal?.aborted) setStaff(result.staff);
    } catch {
      if (!signal?.aborted) setLoadError(true);
    }
  }, [endpoint]);

  useEffect(() => {
    const controller = new AbortController();
    void loadStaff(controller.signal);
    return () => controller.abort();
  }, [loadStaff]);

  async function save(method: "POST" | "PUT" | "DELETE", fields: object, form?: HTMLFormElement) {
    if (busy) return;
    setBusy(true);
    setFeedback(undefined);
    try {
      const response = await fetch(endpoint, {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(fields),
      });
      const result = await response.json();
      if (!response.ok) {
        setFeedback({ text: result.error, error: true });
        return;
      }
      form?.reset();
      if (method === "PUT") {
        setSelectedId(result.employee.id);
        setShowAdd(false);
        setFeedback({ text: `${result.employee.name} added as ${result.employee.staffId}. Set their PIN below.`, error: false });
        await loadStaff();
      } else if (method === "DELETE") {
        setStaff(current => current?.filter(employee => employee.id !== selectedId));
        setSelectedId("");
        setConfirmRemoval(false);
        setFeedback({ text: result.message, error: false });
      } else {
        setFeedback({ text: result.message, error: false });
      }
    } catch {
      setFeedback({ text: "Could not reach the portal. Try again.", error: true });
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>, method: "POST" | "PUT") {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    if (method === "POST") {
      if (!selected) return;
      if (fields.pin !== fields.confirmPin) {
        setFeedback({ text: "The PINs must match.", error: true });
        return;
      }
      fields.staffId = selected.staffId;
    }
    void save(method, fields, form);
  }

  return <section className={`${styles.panel} ${styles.stationLogin}`} aria-labelledby="car-wash-staff-pin-heading">
    <header className={styles.stationLoginHeader}>
      <span className={styles.stationLoginIcon}><UserRoundCog size={22} aria-hidden="true"/></span>
      <div>
        <h2 id="car-wash-staff-pin-heading">Staff Login Settings</h2>
        <p>Register employees and manage their four-digit PINs for actions across Ajaleye.</p>
      </div>
    </header>
    <div className={styles.stationLoginActions}>
      <button type="button" className={styles.gold} disabled={busy || confirmRemoval} aria-expanded={showAdd}
        onClick={() => setShowAdd(value => !value)}>{showAdd ? "Close registration" : "Add staff"}</button>
    </div>
    {showAdd && <form onSubmit={event => submit(event, "PUT")}>
      <fieldset className={styles.stationLoginFields} disabled={busy || confirmRemoval}>
        <label className={styles.staffPinId}>Full name<PersonNameInput name="name" minLength={2} maxLength={120} required/></label>
      </fieldset>
      <button type="submit" disabled={busy || confirmRemoval}>Register staff</button>
    </form>}
    {loadError ? <div className={styles.stationLoginActions}>
      <p role="alert">Could not load the staff list.</p><button type="button" onClick={() => void loadStaff()}>Retry</button>
    </div> : staff ? <label className={styles.staffPinSelect}>Staff member
      <select value={selectedId} disabled={busy || confirmRemoval} onChange={event => {
        setSelectedId(event.target.value);
        setFeedback(undefined);
      }}>
        <option value="">{staff.length ? "Select staff" : "No eligible staff registered"}</option>
        {staff.map(employee => <option key={employee.id} value={employee.id}>{employee.name} ({employee.staffId})</option>)}
      </select>
    </label> : <p role="status">Loading staff…</p>}
    {selected && <form key={selected.id} onSubmit={event => submit(event, "POST")}>
      <fieldset className={styles.stationLoginFields} disabled={busy || confirmRemoval}>
        <label>New PIN
          <input name="pin" type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{4}" maxLength={4} required/>
        </label>
        <label>Confirm PIN
          <input name="confirmPin" type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{4}" maxLength={4} required/>
        </label>
      </fieldset>
      <div className={styles.stationLoginActions}>
        <button type="submit" className={styles.gold} disabled={busy || confirmRemoval}>Save staff PIN</button>
        {!confirmRemoval && <button type="button" disabled={busy} onClick={() => setConfirmRemoval(true)}>Delete Staff</button>}
      </div>
    </form>}
    {selected && confirmRemoval && <div className={styles.stationLoginRemoval}>
      <p>Remove {selected.name} ({selected.staffId})? This revokes their staff access across Ajaleye and keeps their past activity in the records.</p>
      <div className={styles.stationLoginActions}>
        <button type="button" disabled={busy} onClick={() => void save("DELETE", { userId: selected.id })}>Confirm removal</button>
        <button type="button" disabled={busy} onClick={() => setConfirmRemoval(false)}>Cancel</button>
      </div>
    </div>}
    {feedback && <p className={styles.stationLoginFeedback} role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
  </section>;
}
