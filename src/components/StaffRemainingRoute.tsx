import { requireStaffSection } from "@/lib/staff-access";
import type { StaffSection } from "@/lib/staff-navigation";
import { remainingData } from "@/lib/staff-remaining";
import { LockedSection,StaffRedesignShell } from "@/components/StaffRedesignShell";
import { StaffLaundryPage } from "@/components/StaffLaundryPage";
import {StaffLaundryCreate} from "@/components/StaffLaundryCreate";
import {StaffLaundryCount} from "@/components/StaffLaundryCount";
import { StaffPaymentsPage } from "@/components/StaffPaymentsPage";
import { StaffDebtorsPage } from "@/components/StaffDebtorsPage";
import { StaffProfilePage } from "@/components/StaffPersonalPages";
import { StaffClarificationsWorkspace } from "@/components/StaffClarificationsWorkspace";
import { StaffSettingsPage } from "@/components/StaffSettingsPage";
import { StaffPinResetPage } from "@/components/StaffPinResetPage";
const titles:Record<string,[string,string]>={laundry:["Laundry","Manage items from receipt to delivery. No direct payments here."],pos:["Payments","Process payments at this registered centre and issue durable receipts."],debtors:["Debtors","Review legitimate outstanding source balances and management requests."],clarifications:["Clarifications","Review assigned exceptions and submit your own explanation."],profile:["Profile","View your identity, permissions and device information."],"pin-reset":["Reset Staff PIN","Send a private, one-time PIN reset link to the employee's registered email."],settings:["Settings","Configure personal preferences, device security and connection."]};
export async function StaffRemainingRoute({section,orderId}:{section:StaffSection;orderId?:string}){const{context,allowed}=await requireStaffSection(section);const [title,subtitle]=titles[section];let content:React.ReactNode=<LockedSection/>;if(allowed){if(["laundry","pos","debtors"].includes(section)){const data=await remainingData(section,context);content=section==="laundry"?<><StaffLaundryCreate data={data}/><StaffLaundryCount data={data}/><StaffLaundryPage data={data}/></>:section==="pos"?<StaffPaymentsPage data={data} orderId={orderId}/>:<StaffDebtorsPage data={data}/>;}else content=section==="clarifications"?<StaffClarificationsWorkspace/>:section==="profile"?<StaffProfilePage context={context}/>:section==="pin-reset"?<StaffPinResetPage/>:<StaffSettingsPage context={context}/>;}return <StaffRedesignShell context={context} title={title} subtitle={subtitle}>{content}</StaffRedesignShell>}
