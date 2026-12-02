"use client";

import { useState } from "react";
import {
  Building2,
  Check,
  Clock3,
  IdCard,
  Info,
  Laptop,
  Lock,
  Mail,
  Monitor,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";
import type { ManagerProfileData } from "@/lib/manager-profile";

const pretty = (value: string) => value
  .replaceAll("_", " ")
  .replaceAll(".", " · ")
  .toLowerCase()
  .replace(/\b\w/g, (character) => character.toUpperCase());

const time = (value: string | null) => value
  ? new Intl.DateTimeFormat("en-NG", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Africa/Lagos",
    }).format(new Date(value))
  : "—";

export function ManagerProfileWorkspace({ data }: { data: ManagerProfileData }) {
  const [tab, setTab] = useState("My Profile");
  const user = data.user;
  const initials = user.name.split(" ").map((part) => part[0]).slice(0, 2).join("");
  const scope = user.outlets.length ? user.outlets.join(", ") : "Entire Property";

  return <main className="manager-profile-page">
    <section className="pf-main">
      <header className="pf-heading">
        <h1>Profile</h1>
        <p>Manager identity, current effective authority and account security.</p>
      </header>
      <section className="pf-hero">
        <div className="pf-avatar">{initials}</div>
        <span>
          <h2>{user.name}<em>Account {user.active ? "Active" : "Inactive"}</em></h2>
          <p>{user.staffId} &nbsp; | &nbsp; {user.role === "OWNER" ? "Owner using Manager Portal" : "Operations Manager"}</p>
          <small><Mail />{user.email}<i /><IdCard />Scope: {scope}</small>
        </span>
      </section>
      <nav className="pf-tabs">
        {["My Profile", "Security & Access", "Devices & Sessions", "Recent Activity"].map((value) =>
          <button className={tab === value ? "active" : ""} onClick={() => setTab(value)} key={value}>{value}</button>)}
      </nav>
      <section className="pf-kpis">
        <Kpi Icon={UserRound} label="Account" value={user.active ? "Active" : "Inactive"} />
        <Kpi Icon={IdCard} label="Staff ID" value={user.staffId} />
        <Kpi Icon={Building2} label="Service Areas" value={user.outlets.length ? String(user.outlets.length) : "Property-wide"} />
        <Kpi Icon={ShieldCheck} label="Permissions" value={String(user.permissions.length)} />
        <Kpi Icon={Clock3} label="Last Verified" value={time(user.lastLogin)} />
      </section>
      {tab === "My Profile" ? <>
        <section className="pf-grid">
          <Panel title="Identity" note="Read Only" Icon={IdCard}>
            <dl>
              <dt>Full Name</dt><dd>{user.name}</dd>
              <dt>Staff ID</dt><dd>{user.staffId}</dd>
              <dt>Employment Role</dt><dd>{user.role === "OWNER" ? "Owner / Manager Portal Access" : "Operations Manager"}</dd>
              <dt>Account Email</dt><dd>{user.email}</dd>
            </dl>
            <p className="pf-info"><Info />Contact details and owner identities are protected administrative records.</p>
          </Panel>
          <Panel title="Access Summary" note="Effective Authority" Icon={ShieldCheck}>
            <ul className="pf-access">{user.permissions.length
              ? user.permissions.slice(0, 8).map((permission) => <li key={permission}><Check />{pretty(permission)}</li>)
              : <>
                <li><Check />Operational oversight</li>
                <li><Check />Booking and service supervision</li>
                <li><Check />Verified staff activity review</li>
                <li><Check />Clarification review and resolution</li>
              </>}
            </ul>
          </Panel>
          <Panel title="Protected Controls" note="Owner Controlled" Icon={Lock}>
            <ul className="pf-restricted">
              {["Owner account changes", "Hotel-wide security configuration", "Audit retention controls"].map((value) =>
                <li key={value}>{value}<em>Owner Only</em></li>)}
            </ul>
            <p className="pf-info"><Info />Staff registration, service access and PIN resets are available from Staff &amp; Service Access.</p>
          </Panel>
          <Panel title="Current Device" Icon={Monitor}>
            <p className="pf-device"><Laptop /><span><b>Current browser</b><small>Authenticated manager session · Verified {time(user.lastLogin)}</small></span><em>Current</em></p>
            <p className="pf-info"><Info />This system does not currently persist a separate device-session inventory.</p>
          </Panel>
        </section>
        <section className="pf-bottom">
          <Panel title="Recent Personal Activity" Icon={Clock3}>
            {data.activity.slice(0, 3).map((item) => <p className="pf-activity" key={item.id}><time>{time(item.at)}</time><span>{item.text}</span></p>)}
            {!data.activity.length && <p className="pf-empty">No personal activity recorded.</p>}
          </Panel>
          <SecuritySummary />
        </section>
      </> : tab === "Recent Activity" ?
        <Panel title="Recent Personal Activity" Icon={Clock3}>
          {data.activity.map((item) => <p className="pf-activity" key={item.id}><time>{time(item.at)}</time><span><b>{item.module}</b> — {item.text}</span></p>)}
        </Panel>
      : tab === "Devices & Sessions" ?
        <Panel title="Devices & Sessions" Icon={Monitor}>
          <p className="pf-device"><Laptop /><span><b>Current Browser Session</b><small>Last verified {time(user.lastLogin)}</small></span><em>Current</em></p>
          <p className="pf-info"><Info />This system does not currently persist a separate device-session inventory.</p>
        </Panel>
      : <SecuritySummary />}
      <footer className="pf-footer"><i />Data updated live<span>•</span>{scope}<span>•</span>Read only (manager account)</footer>
    </section>
    <aside className="pf-security">
      <header><h2>Security &amp; Password</h2><X /></header>
      <p>Account security status for this Manager account.</p>
      <section>
        <p><Lock /><span><b>Password</b><small>Managed through authenticated account security</small></span></p>
        <p><ShieldCheck /><span><b>Individual staff PINs</b><small>Reset from Staff &amp; Service Access</small></span></p>
        <p><Check /><span><b>Last Verification</b><small>{time(user.lastLogin)}</small></span></p>
      </section>
      <p className="pf-info"><Info />Operational actions require the responsible employee’s Staff ID and fresh four-digit PIN.</p>
    </aside>
  </main>;
}

function Kpi({ Icon, label, value }: { Icon: typeof UserRound; label: string; value: string }) {
  return <article><Icon /><span>{label}</span><strong>{value}</strong></article>;
}

function Panel({ title, note, Icon, children }: { title: string; note?: string; Icon: typeof UserRound; children: React.ReactNode }) {
  return <article className="pf-panel"><header><Icon /><h2>{title}</h2>{note && <span>{note}</span>}</header>{children}</article>;
}

function SecuritySummary() {
  return <Panel title="Security Model" Icon={ShieldCheck}>
    <p className="pf-info"><Info />Manager access uses the authenticated account. POS and Kitchen actions additionally require a fresh individual four-digit staff PIN for each saved action.</p>
  </Panel>;
}
