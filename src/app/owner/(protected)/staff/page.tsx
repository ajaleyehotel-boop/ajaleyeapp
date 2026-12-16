import { ReportPeriodFilter } from "@/components/ReportPeriodFilter";
import { reportPeriodFilter, type ReportPeriodParams } from "@/lib/report-period-filter";
import {
  BarChart3,
  Building2,
  Clock3,
  KeyRound,
  Search,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from "lucide-react";
import Link from "next/link";
import { StaffAdministration } from "@/components/StaffAdministration";
import { EmployeeAccessActions } from "@/components/EmployeeAccessActions";
import { OwnerLoginAccounts } from "@/components/OwnerLoginAccounts";
import { getStaffOverview } from "@/lib/staff";

const money = (value: number) => new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
}).format(value / 100);

const colors = ["#f6bf49", "#ad36ef", "#2899f2", "#20d07b", "#ff6548", "#8a9aa2"];

export default async function StaffPage({ searchParams }: {
  searchParams: Promise<ReportPeriodParams & { view?: string; q?: string; role?: string; status?: string; outlet?: string }>;
}) {
  const params = await searchParams;
  const view = params.view === "directory" || params.view === "logins" || params.view === "overview" ? params.view : "register";
  const { range, period, filter, from, to, currentYear } = reportPeriodFilter({ ...params, range: params.range ?? "month" });
  const data = view === "directory" || view === "overview" ? await getStaffOverview(params, range, from, to) : null;

  return <main className="staff-page">
    <header className="staff-heading"><h1>Staff Management</h1></header>
    <nav className="staff-actions owner-staff-tabs" aria-label="Staff management">
      <Link href="/owner/staff" aria-current={view === "register" ? "page" : undefined}><UserPlus/> Register Employee</Link>
      <Link href="/owner/staff?view=directory" aria-current={view === "directory" ? "page" : undefined}><Users/> Staff Directory</Link>
      <Link href="/owner/staff?view=logins" aria-current={view === "logins" ? "page" : undefined}><KeyRound/> Manager &amp; Station Logins</Link>
      <Link href="/owner/staff?view=overview" aria-current={view === "overview" ? "page" : undefined}><BarChart3/> Overview</Link>
    </nav>
    {view === "register" && <StaffAdministration/>}
    {view === "logins" && <OwnerLoginAccounts/>}
    {data && <>
    {!data.connected && <div className="staff-banner">Database unavailable. Connect PostgreSQL and apply the migrations to begin managing staff.</div>}
    {view === "overview" && <ReportPeriodFilter action="/owner/staff"
      key={JSON.stringify([filter.toString(), params.outlet, params.role, params.status])}
      period={period} from={filter.get("from") ?? undefined} to={filter.get("to") ?? undefined}
      year={filter.get("year") ?? undefined} currentYear={currentYear}>
      <input type="hidden" name="view" value="overview"/>
      <label>Service area<select name="outlet" defaultValue={params.outlet ?? ""}>
        <option value="">All service areas</option>
        {data.outletOptions.map(outlet => <option key={outlet.id} value={outlet.id}>{outlet.name}</option>)}
      </select></label>
      <label>Role<select name="role" defaultValue={params.role ?? ""}>
        <option value="">All roles</option>
        {data.roleOptions.map(role => <option key={role}>{role}</option>)}
      </select></label>
      <label>Account status<select name="status" defaultValue={params.status ?? ""}>
        <option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
      </select></label>
    </ReportPeriodFilter>}
    <section className="staff-kpis">
      <Kpi Icon={Users} label="Personnel Accounts" value={String(data.total)} note={`${data.active} active accounts`} tone="purple"/>
      <Kpi Icon={UserCheck} label="Active Accounts" value={String(data.active)} note="Authorized accounts only" tone="blue"/>
      <Kpi Icon={Building2} label="Assigned Staff" value={String(data.assignedStaff)} note="Active staff with service access" tone="gold"/>
      <Kpi Icon={UserX} label="Inactive Accounts" value={String(data.inactive)} note="Login and action access disabled" tone="red"/>
    </section>
    {view === "overview" && <section className="staff-overview">
      <Panel id="departments" title="Staff by Service Area" Icon={Building2}>{data.departments.length ? <div className="staff-donut"><div style={{ background: donut(data.departments.map((item) => item.percentage)) }}><span>{data.assignedStaff}<small>Assigned staff</small></span></div><ul>{data.departments.map((item, index) => <li key={item.name}><i style={{ background: colors[index % colors.length] }}/><span>{item.name}</span><b>{item.count}</b><small>{item.percentage}%</small></li>)}</ul></div> : <Empty text="No service-area assignments recorded."/>}</Panel>
      <Panel id="pin-readiness" title="Identity & PIN Readiness" Icon={KeyRound}><div className="attendance-summary"><Status label="Active staff" value={data.activeStaff} total={data.activeStaff} tone="green"/><Status label="PIN ready" value={data.pinReady} total={data.activeStaff} tone="green"/><Status label="PIN setup pending" value={data.pinPending} total={data.activeStaff} tone="gold"/><Status label="Unassigned staff" value={data.unassignedStaff} total={data.activeStaff} tone="red"/><div className="attendance-note">Each protected staff action requires that employee’s Staff ID and private four-digit PIN. Verification authorizes one action and does not keep the employee signed in.</div></div></Panel>
    </section>}
    {view === "directory" && <section id="staff-list" className="staff-panel staff-list">
      <header><div><Users/><span><h2>Staff List</h2><small>Authenticated identities, account status, and assigned service areas.</small></span></div><form><input type="hidden" name="view" value="directory"/><label><Search/><input name="q" defaultValue={params.q ?? ""} placeholder="Search name, email or staff ID…"/></label><select name="outlet" defaultValue={params.outlet ?? ""}><option value="">All service areas</option>{data.outletOptions.map((outlet) => <option key={outlet.id} value={outlet.id}>{outlet.name}</option>)}</select><select name="role" defaultValue={params.role ?? ""}><option value="">All roles</option>{data.roleOptions.map((role) => <option key={role}>{role}</option>)}</select><select name="status" defaultValue={params.status ?? ""}><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select><button>Apply</button></form></header>
      <div className="table-scroll"><table><thead><tr><th>#</th><th>Staff ID</th><th>Name</th><th>Email</th><th>Service Area</th><th>Role</th><th>Verification</th><th>Account</th><th>Access</th></tr></thead><tbody>{data.staff.map((staff, index) => <tr key={staff.id}><td>{index + 1}</td><td>{staff.staffId}</td><td><b>{staff.name}</b></td><td>{staff.email}</td><td>{staff.outlets.join(", ") || (staff.permissions.includes("car-wash.manage") ? "Car Wash" : null) || (staff.role === "STAFF" ? "Unassigned" : "Property-wide")}</td><td>{staff.role}</td><td>{staff.role === "STAFF" ? <span className={`staff-badge ${staff.pinConfigured ? "active" : "away"}`}>{staff.pinConfigured ? "4-digit PIN ready" : "PIN setup required"}</span> : <span className="staff-badge active">Portal password</span>}</td><td><span className={`staff-badge ${staff.active ? "active" : "inactive"}`}>{staff.active ? "Active" : "Inactive"}</span></td><td><EmployeeAccessActions userId={staff.id} name={staff.name} pinConfigured={staff.pinConfigured} active={staff.active} directoryRole={staff.role}/></td></tr>)}</tbody></table></div>
      {!data.staff.length && <Empty text="No staff records match these filters."/>}
    </section>}
    {view === "overview" && <section className="staff-bottom">
      <Panel id="performance" title="Sales Performance" Icon={BarChart3}>{data.staff.some((staff) => staff.orders) ? <div className="staff-performance">{data.staff.filter((staff) => staff.orders).sort((a, b) => b.salesMinor - a.salesMinor).slice(0, 6).map((staff, index) => <div key={staff.id}><b>{index + 1}</b><span>{staff.name}<small>{staff.outlets.join(", ") || "Unassigned"} · {staff.orders} orders</small></span><strong>{money(staff.salesMinor)}</strong></div>)}</div> : <Empty text="No completed staff-attributed sales for this period."/>}</Panel>
      <Panel title="Recent Staff Activity" Icon={Clock3}>{data.recent.length ? <div className="staff-recent">{data.recent.map((item) => <div key={item.id}><span>{item.name}<small>{item.action}</small></span><time>{new Intl.DateTimeFormat("en-NG", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }).format(new Date(item.at))}</time></div>)}</div> : <Empty text="No staff audit activity recorded for this period."/>}</Panel>
    </section>}
    </>}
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
