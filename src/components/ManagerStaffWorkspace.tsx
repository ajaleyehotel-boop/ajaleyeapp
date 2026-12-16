"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Eye,
  KeyRound,
  Mail,
  MapPin,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
  UserX,
  X,
} from "lucide-react";
import { StaffAdministration } from "@/components/StaffAdministration";
import { EmployeeAccessActions } from "@/components/EmployeeAccessActions";
import type { ManagerStaffData, ManagerStaffMember } from "@/lib/manager-staff";

const pretty = (value: string) => value
  .replaceAll("_", " ")
  .replaceAll(".", " ")
  .toLowerCase()
  .replace(/\b\w/g, (character) => character.toUpperCase());

const time = (value: string | null) => value
  ? new Intl.DateTimeFormat("en-NG", {
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit",
      timeZone: "Africa/Lagos",
    }).format(new Date(value))
  : "No action recorded today";

export function ManagerStaffWorkspace({ data }: { data: ManagerStaffData }) {
  const [location, setLocation] = useState("");
  const [status, setStatus] = useState("");
  const [pin, setPin] = useState("");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(data.staff[0]?.id ?? "");

  const rows = useMemo(() => data.staff.filter((person) => (
    (!location || person.outlets.includes(location))
    && (!status || person.status === status)
    && (!pin || (pin === "READY" ? person.pinConfigured : !person.pinConfigured))
    && (!query || `${person.name} ${person.staffId} ${person.email}`.toLowerCase().includes(query.toLowerCase()))
  )), [data.staff, location, pin, query, status]);

  const selected = data.staff.find((person) => person.id === selectedId);
  const setupAlerts = [
    data.unassignedStaff ? `${data.unassignedStaff} staff account${data.unassignedStaff === 1 ? " has" : "s have"} no service-area assignment.` : "",
    data.pinPending ? `${data.pinPending} active staff account${data.pinPending === 1 ? " needs" : "s need"} private PIN setup.` : "",
    data.inactiveAccounts ? `${data.inactiveAccounts} staff account${data.inactiveAccounts === 1 ? " is" : "s are"} inactive.` : "",
  ].filter(Boolean);

  return <main className="manager-staff-page">
    <section className="mt-main">
      <header className="mt-heading"><h1>Staff &amp; Service Access</h1><p>Register staff, review service-area access, and confirm individual action verification.</p></header>
      {!data.connected && <p className="mt-empty">Staff records are temporarily unavailable.</p>}
      <StaffAdministration/>
      <section className="mt-kpis">
        <Kpi Icon={Users} label="Staff Accounts" value={data.staff.length}/>
        <Kpi Icon={UserCheck} label="Active Accounts" value={data.activeAccounts}/>
        <Kpi Icon={UserX} label="Inactive Accounts" value={data.inactiveAccounts} warning/>
        <Kpi Icon={Building2} label="Assigned Staff" value={data.assignedStaff}/>
        <Kpi Icon={AlertTriangle} label="Unassigned Staff" value={data.unassignedStaff} warning/>
        <Kpi Icon={ShieldCheck} label="Verified Actions Today" value={data.verifiedActionsToday}/>
      </section>
      <section className="mt-filters">
        <select aria-label="Filter by service area" value={location} onChange={(event) => setLocation(event.target.value)}><option value="">All Service Areas</option>{data.serviceAreas.map((area) => <option key={area.location} value={area.location}>{area.location}</option>)}</select>
        <select aria-label="Filter by account status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All Account States</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select>
        <select aria-label="Filter by PIN readiness" value={pin} onChange={(event) => setPin(event.target.value)}><option value="">All PIN States</option><option value="READY">PIN Ready</option><option value="PENDING">PIN Setup Required</option></select>
        <label><Search/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, ID or email"/></label>
      </section>
      <StaffList rows={rows} selected={selectedId} select={setSelectedId}/>
      <section className="mt-bottom">
        <Panel Icon={AlertTriangle} title={`Access Setup Alerts (${setupAlerts.length})`}>
          {setupAlerts.map((alert) => <p className="mt-alert" key={alert}><i/><span>{alert}</span><AlertTriangle/></p>)}
          {!setupAlerts.length && <p className="mt-empty">Every active staff account has a PIN and service-area assignment.</p>}
        </Panel>
        <Panel Icon={Building2} title="Service-Area Access">
          {data.serviceAreas.map((area) => <p className="mt-cover" key={area.location}><b>{area.location}</b><span>{area.active} active / {area.assigned} assigned</span><CheckCircle2 className={area.active === area.assigned ? "" : "gap"}/></p>)}
          {!data.serviceAreas.length && <p className="mt-empty">No service-area assignments recorded.</p>}
        </Panel>
      </section>
      <footer className="mt-footer"><i/>Data updated live<span>•</span>Staff identities and access only<span>•</span>Every protected action requires Staff ID + four-digit PIN</footer>
    </section>
    {selected ? <StaffDetail key={selected.id} person={selected}/> : <aside className="mt-detail empty"><Users/><h2>No staff account selected</h2><p>Registered staff identities will appear here.</p></aside>}
  </main>;
}

function Kpi({ Icon, label, value, warning = false }: { Icon: typeof Users; label: string; value: number; warning?: boolean }) {
  return <article className={warning && value ? "warning" : ""}><Icon/><span>{label}</span><strong>{value}</strong></article>;
}

function StaffList({ rows, selected, select }: { rows: ManagerStaffMember[]; selected: string; select: (id: string) => void }) {
  return <>
    <div className="mt-table"><table><thead><tr><th>Staff</th><th>ID</th><th>Email</th><th>Service Areas</th><th>Authorized Actions</th><th>PIN</th><th>Account</th></tr></thead><tbody>{rows.map((person) => <tr className={person.id === selected ? "selected" : ""} onClick={() => select(person.id)} key={person.id}><td><b>{person.name}</b></td><td>{person.staffId}</td><td>{person.email}</td><td>{person.outlets.join(", ") || "Unassigned"}</td><td>{person.permissions.length}</td><td><Status value={person.pinConfigured ? "PIN READY" : "SETUP REQUIRED"} warning={!person.pinConfigured}/></td><td><Status value={person.status} warning={person.status === "INACTIVE"}/></td></tr>)}</tbody></table>{!rows.length && <p className="mt-empty">No staff accounts match these filters.</p>}</div>
    <div className="mt-mobile-list">{rows.map((person) => <button className={person.id === selected ? "selected" : ""} onClick={() => select(person.id)} key={person.id}><span><b>{person.name}</b><small>{person.outlets.join(", ") || "Unassigned"} • {person.staffId}</small></span><small>{person.pinConfigured ? "PIN ready" : "PIN pending"}</small><Status value={person.status} warning={person.status === "INACTIVE"}/></button>)}</div>
  </>;
}

function Status({ value, warning = false }: { value: string; warning?: boolean }) {
  return <em className={warning ? "warning" : ""}>{pretty(value)}</em>;
}

function Panel({ Icon, title, children }: { Icon: typeof Users; title: string; children: React.ReactNode }) {
  return <article className="mt-panel"><header><Icon/><h2>{title}</h2></header>{children}</article>;
}

function StaffDetail({ person }: { person: ManagerStaffMember }) {
  return <aside className="mt-detail">
    <header><div><h2>Staff Access — {person.name}</h2><p>Identity, assignments and authorized actions.</p></div><X aria-hidden="true"/></header>
    <section className="mt-person"><Users/><span><b>{person.name}</b><small>{person.staffId}</small></span><Status value={person.status} warning={person.status === "INACTIVE"}/></section>
    {person.status === "ACTIVE" && <EmployeeAccessActions userId={person.id} name={person.name} pinConfigured={person.pinConfigured}/>}
    <dl>
      <dt><Mail/>Email</dt><dd>{person.email}</dd>
      <dt><MapPin/>Service Areas</dt><dd>{person.outlets.join(", ") || "Unassigned"}</dd>
      <dt><KeyRound/>Staff PIN</dt><dd>{person.pinConfigured ? "Private PIN ready" : "Setup required"}</dd>
      <dt><ShieldCheck/>Verification</dt><dd>Required for every action</dd>
      <dt><Eye/>Latest Activity</dt><dd>{time(person.lastActivityAt)}</dd>
    </dl>
    <section className="mt-permissions"><h3>Authorized Actions</h3>{person.permissions.slice(0, 8).map((permission) => <span key={permission}><ShieldCheck/>{pretty(permission)}</span>)}{!person.permissions.length && <p>No delegated actions recorded.</p>}<small>Managers may register staff and review assignments, but cannot reveal a PIN or act as the employee.</small></section>
    <section className="mt-activity"><h3><Eye/>Recent Verified Activity</h3>{person.activity.slice(0, 5).map((activity) => <p key={activity.id}><i/><time>{time(activity.at)}</time><span>{activity.text}</span></p>)}{!person.activity.length && <p>No staff-attributed activity recorded today.</p>}</section>
    <p className="mt-guard"><ShieldCheck/>The Staff ID and private four-digit PIN authorize one protected action only. The employee is not kept signed in.</p>
  </aside>;
}
