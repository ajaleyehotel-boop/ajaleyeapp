import { notFound } from "next/navigation";
import { ClipboardCheck,ShieldCheck } from "lucide-react";
const sections={
 orders:["Orders & Service Monitoring","Track property-wide service orders, staff attribution, production history, settlement status and traceable corrections."],
 "bar-lounge":["Indoor Bar & Lounge","Monitor both service areas, preparation, collection, delays, handovers, stock availability and responsible employees without sales values."],
 laundry:["Laundry Oversight","Track garments, processing stages, deadlines, delivery, staff custody, damaged or missing items and adjustment requests."],
 hall:["Hall Bookings & Events","Manage the single hotel hall, booking conflicts, setup requirements, assigned staff and operational clearance."],
 "purchase-requests":["Purchase Requests & Suppliers","Prepare quantity-based purchase requests, maintain authorized supplier contacts and follow owner approval through delivery."],
 "cash-handovers":["Cash Handovers & Verification","Independently count assigned cashier handovers, verify permitted payments and escalate discrepancies without exposing business-wide totals."],
 clarifications:["Clarifications & Operational Approvals","Review staff explanations and evidence, request further information, record delegated decisions and escalate financial consequences."],
 "guest-follow-up":["Guest Issues & Debt Follow-up","Track complaints, service recovery, assigned follow-up, contact attempts, commitments and escalations."],
 "operational-reports":["Operational Reports","Review preparation time, service delays, occupancy, room turnaround, laundry completion, verified staff activity, waste and stock discrepancies."],
 audit:["Operational Audit Trail","Inspect operational actions, assignment changes, booking updates, approvals and blocked actions without restricted owner or financial details."],
 profile:["Manager Profile","View identity, effective permissions, assigned scope, active sessions and recent personal activity. Permissions remain read-only."],
 settings:["Manager Settings","Manage appearance, notifications, accessibility, device preferences, automatic locking and synchronization."],
} as const;
export default async function ManagerSectionPage({params}:{params:Promise<{section:string}>}){const{section}=await params;const item=sections[section as keyof typeof sections];if(!item)notFound();return <main className="manager-section-page"><header><span>Manager Operations</span><h1>{item[0]}</h1><p>{item[1]}</p></header><section><ClipboardCheck/><div><h2>Operational workspace foundation</h2><p>This route is reserved in the approved 17-section manager architecture. Its live workflow will use property records, individual manager verification and the financial restrictions defined for this section.</p><span><ShieldCheck/> No owner-wide revenue, cost or profit data will be exposed.</span></div></section></main>}
