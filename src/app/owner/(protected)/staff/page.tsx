import {
  Activity,
  BarChart3,
  Building2,
  Clock3,
  KeyRound,
  Search,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from "lucide-react";
import { StaffAdministration } from "@/components/StaffAdministration";
import { OwnerLoginAccounts } from "@/components/OwnerLoginAccounts";
import { getStaffOverview } from "@/lib/staff";

const money = (value: number) => new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
}).format(value / 100);

const colors = ["#f6bf49", "#ad36ef", "#2899f2", "#20d07b", "#ff6548", "#8a9aa2"];

export default async function StaffPage({ searchParams }: {
  searchParams: Promise<{ q?: string; role?: string; status?: string; outlet?: string }>;
}) {
  const params = await searchParams;
  const data = await getStaffOverview(params);

  return <main className="staff-page">
    <header className="staff-heading"><span>People &amp; access</span><h1>Staff Oversight</h1><p>Manage staff identities, service-area assignments, account access, and individual action attribution.</p></header>
    {!data.connected && <div className="staff-banner">Database unavailable. Connect PostgreSQL and apply the migrations to begin managing staff.</div>}
    <section className="staff-kpis">
      <Kpi Icon={Users} label="Personnel Accounts" value={String(data.total)} note={`${data.active} active accounts`} tone="purple"/>
      <Kpi Icon={UserCheck} label="Active Accounts" value={String(data.active)} note="Authorized accounts only" tone="blue"/>
      <Kpi Icon={Building2} label="Assigned Staff" value={String(data.assignedStaff)} note="Active staff with service access" tone="gold"/>
      <Kpi Icon={UserX} label="Inactive Accounts" value={String(data.inactive)} note="Login and action access disabled" tone="red"/>
    </section>
    <nav className="staff-actions">
      <a href="#staff-admin"><UserPlus/> Add New Staff</a>
      <a href="#staff-list"><Activity/> Staff Activity</a>
      <a href="#departments"><Building2/> Service Areas</a>
      <a href="#pin-readiness"><KeyRound/> PIN Readiness</a>
      <a href="#performance"><BarChart3/> Performance</a>
    </nav>
    <OwnerLoginAccounts/>
    <StaffAdministration/>
    <section className="staff-overview">
      <Panel id="departments" title="Staff by Service Area" Icon={Building2}>{data.departments.length ? <div className="staff-donut"><div style={{ background: donut(data.departments.map((item) => item.percentage)) }}><span>{data.assignedStaff}<small>Assigned staff</small></span></div><ul>{data.departments.map((item, index) => <li key={item.name}><i style={{ background: colors[index % colors.length] }}/><span>{item.name}</span><b>{item.count}</b><small>{item.percentage}%</small></li>)}</ul></div> : <Empty text="No service-area assignments recorded."/>}</Panel>
      <Panel id="pin-readiness" title="Identity & PIN Readiness" Icon={KeyRound}><div className="attendance-summary"><Status label="Active staff" value={data.activeStaff} total={data.activeStaff} tone="green"/><Status label="PIN ready" value={data.pinReady} total={data.activeStaff} tone="green"/><Status label="PIN setup pending" value={data.pinPending} total={data.activeStaff} tone="gold"/><Status label="Unassigned staff" value={data.unassignedStaff} total={data.activeStaff} tone="red"/><div className="attendance-note">Each protected staff action requires that employee’s Staff ID and private four-digit PIN. Verification authorizes one action and does not keep the employee signed in.</div></div></Panel>
    </section>
    <section id="staff-list" className="staff-panel staff-list">
      <header><div><Users/><span><h2>Staff List</h2><small>Authenticated identities, account status, and assigned service areas.</small></span></div><form><label><Search/><input name="q" defaultValue={params.q ?? ""} placeholder="Search name, email or staff ID…"/></label><select name="outlet" defaultValue={params.outlet ?? ""}><option value="">All service areas</option>{data.outletOptions.map((outlet) => <option key={outlet.id} value={outlet.id}>{outlet.name}</option>)}</select><select name="role" defaultValue={params.role ?? ""}><option value="">All roles</option>{data.roleOptions.map((role) => <option key={role}>{role}</option>)}</select><select name="status" defaultValue={params.status ?? ""}><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select><button>Apply</button></form></header>
      <div className="table-scroll"><table><thead><tr><th>#</th><th>Staff ID</th><th>Name</th><th>Email</th><th>Service Area</th><th>Role</th><th>Verification</th><th>Account</th></tr></thead><tbody>{data.staff.map((staff, index) => <tr key={staff.id}><td>{index + 1}</td><td>{staff.staffId}</td><td><b>{staff.name}</b></td><td>{staff.email}</td><td>{staff.outlets.join(", ") || (staff.role === "STAFF" ? "Unassigned" : "Property-wide")}</td><td>{staff.role}</td><td>{staff.role === "STAFF" ? <span className={`staff-badge ${staff.pinConfigured ? "active" : "away"}`}>{staff.pinConfigured ? "4-digit PIN ready" : "PIN setup required"}</span> : <span className="staff-badge active">Portal password</span>}</td><td><span className={`staff-badge ${staff.active ? "active" : "inactive"}`}>{staff.active ? "Active" : "Inactive"}</span></td></tr>)}</tbody></table></div>
      {!data.staff.length && <Empty text="No staff records match these filters."/>}
    </section>
    <section className="staff-bottom">
      <Panel id="performance" title="Sales Performance (This Month)" Icon={BarChart3}>{data.staff.some((staff) => staff.orders) ? <div className="staff-performance">{data.staff.filter((staff) => staff.orders).sort((a, b) => b.salesMinor - a.salesMinor).slice(0, 6).map((staff, index) => <div key={staff.id}><b>{index + 1}</b><span>{staff.name}<small>{staff.outlets.join(", ") || "Unassigned"} · {staff.orders} orders</small></span><strong>{money(staff.salesMinor)}</strong></div>)}</div> : <Empty text="No completed staff-attributed sales this month."/>}</Panel>
      <Panel title="Recent Staff Activity" Icon={Clock3}>{data.recent.length ? <div className="staff-recent">{data.recent.map((item) => <div key={item.id}><span>{item.name}<small>{item.action}</small></span><time>{new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(item.at))}</time></div>)}</div> : <Empty text="No staff audit activity recorded yet."/>}</Panel>
    </section>
    <section className="staff-panel"><header><ShieldCheck/><span><h2>One-Action Verification</h2><small>Private employee attribution</small></span></header><p className="attendance-note">Staff PINs are never displayed here. Managers and owners may register staff and trigger the approved email reset process, but each employee must privately create and enter their own four-digit PIN for every protected order or service action.</p></section>
  </main>;
}

function Kpi({ Icon, label, value, note, tone }: { Icon: typeof Users; label: string; value: string; note: string; tone: string }) {
  return <article className={`staff-kpi ${tone}`}><Icon/><span><small>{label}</small><strong>{value}</strong><b>{note}</b></span></article>;
}

function Panel({ title, Icon, children, id }: { title: string; Icon: typeof Users; children: React.ReactNode; id?: string }) {
  return <article id={id} className="staff-panel"><header><Icon/><h2>{title}</h2></header>{children}</article>;
}

function Status({ label, value, total, tone }: { label: string; value: number; total: number; tone: string }) {
  const percentage = total ? Math.round(value / total * 100) : 0;
  return <div><span>{label}</span><b>{value}</b><i><em className={tone} style={{ width: `${percentage}%` }}/></i><small>{percentage}%</small></div>;
}

function Empty({ text }: { text: string }) {
  return <div className="staff-empty">{text}</div>;
}

function donut(values: number[]) {
  let sum = 0;
  return `conic-gradient(${values.map((value, index) => {
    const start = sum;
    sum += value;
    return `${colors[index % colors.length]} ${start}% ${sum}%`;
  }).join(",")})`;
}
