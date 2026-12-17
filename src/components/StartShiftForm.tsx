"use client";

import { serviceLocationLabel } from "@/lib/service-location-label";
import { useActionState, useMemo, useState } from "react";
import { Bell, BriefcaseBusiness, ChefHat, ClipboardList, Info, LockKeyhole, LogOut, MapPin, Monitor, Play, Receipt, Sofa, UsersRound, Wine } from "lucide-react";
import { startStaffShift } from "@/app/actions/staff-shift";
import { staffLogout } from "@/app/actions/auth";
import { StaffMobileNav, StaffSidebar } from "@/components/StaffSidebar";

type Setup = NonNullable<Awaited<ReturnType<typeof import("@/lib/staff-shift").getStaffShiftSetup>>>;
const icons = { ORDER_TAKING: ClipboardList, KITCHEN: ChefHat, RECEPTION_POS: Monitor, INDOOR_BAR_POS: Wine, LOUNGE_POS: Sofa } as const;

export function StartShiftForm({ setup }: { setup: Setup }) {
  const assigned = setup.duties.filter(duty => duty.assigned);
  const [dutyId, setDutyId] = useState(assigned[0]?.id ?? "");
  const [outletId, setOutletId] = useState(setup.user.outlets[0]?.outlet.id ?? "");
  const [state, action, pending] = useActionState(startStaffShift, {});
  const selected = setup.duties.find(duty => duty.id === dutyId);
  const paymentDuty = dutyId.endsWith("_POS");
  const outlet = useMemo(() => setup.user.outlets.find(item => item.outlet.id === outletId)?.outlet, [outletId, setup.user.outlets]);
  const initials = setup.user.name.split(" ").slice(0,2).map(part => part[0]).join("").toUpperCase();
  return <main className="shift-setup-app">
    <StaffSidebar className="shift-setup-side" name={setup.user.name} staffId={setup.user.staffId} activeShift={false}/>
    <header className="shift-setup-mobile-head"><img src="/staff-assets/brand/ajaleye-wordmark-dark.webp" alt="Ajaleye"/><b>{initials}</b></header>
    <section className="shift-setup-main"><p className="shift-eyebrow">Staff Operations</p><h1>Select Duty &amp; Start Shift</h1><p className="shift-subtitle">Choose your assigned duty for this shift and provide opening details.</p><div className="shift-info"><Info/> Only your assigned duties are available. Payment duties require a registered terminal.</div>
      <form action={action}>
        <input type="hidden" name="duty" value={dutyId}/><input type="hidden" name="outletId" value={outletId}/>
        <h2>Your Permitted Duties</h2><div className="shift-duty-grid assigned">{assigned.length ? assigned.map(duty => <Duty key={duty.id} duty={duty} selected={dutyId === duty.id} onSelect={() => setDutyId(duty.id)}/>) : <p className="shift-no-duty">No operational duties are assigned to this account.</p>}</div>
        <h2 className="shift-other-title">Other Duties <small>(Not Assigned)</small></h2><div className="shift-duty-grid locked">{setup.duties.filter(duty => !duty.assigned).map(duty => <Duty key={duty.id} duty={duty} locked/>)}</div>
        <hr/><h2>Shift Details</h2><div className="shift-detail-grid"><label>Registered Terminal<span><Monitor/><b>{selected?.terminal ?? "Not assigned"}</b><small>{paymentDuty ? "Registered payment terminal." : "Assigned automatically for this device."}</small><LockKeyhole/></span></label><label>Location<span><MapPin/><b>{serviceLocationLabel(outlet?.name, "Select service area")}</b><small>Based on your outlet assignment.</small><LockKeyhole/></span></label><label className="wide">Service Area<span><UsersRound/><select value={outletId} onChange={event => setOutletId(event.target.value)}>{setup.user.outlets.map(item => <option key={item.outlet.id} value={item.outlet.id}>{serviceLocationLabel(item.outlet.name)}</option>)}</select></span></label><label>Opening Cash (₦)<span className={paymentDuty ? "editable" : "disabled"}><Receipt/><input name="openingCash" type="number" min="0" step="1" defaultValue="0" disabled={!paymentDuty}/></span></label><label>Opening Notes (Optional)<span className="editable"><ClipboardList/><input name="notes" maxLength={300} placeholder="E.g. Cash received from previous shift…"/></span></label></div>
        {state.error && <p className="shift-error">{state.error}</p>}<button className="shift-start-button" disabled={pending || !assigned.length}><Play/> {pending ? "Starting Shift…" : "Start Shift"}</button>
      </form>
    </section><StaffMobileNav activeShift={false}/>
  </main>;
}

function Duty({ duty, selected, locked, onSelect }: { duty: Setup["duties"][number]; selected?: boolean; locked?: boolean; onSelect?: () => void }) { const Icon = icons[duty.id]; return <button type="button" className={`shift-duty ${selected ? "selected" : ""} ${locked ? "is-locked" : ""}`} disabled={locked} onClick={onSelect}><Icon/><span><b>{duty.label}</b><em>{locked ? "Not assigned" : "Assigned"}</em><small>{duty.description}</small></span>{locked ? <LockKeyhole/> : <i/>}</button>; }
