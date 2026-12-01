import { requireStaffSection } from "@/lib/staff-access";
import { getReceptionData } from "@/lib/staff-redesign";
import { LockedSection,StaffRedesignShell } from "@/components/StaffRedesignShell";
import { StaffReceptionRedesign } from "@/components/StaffReceptionRedesign";
export default async function Page(){const{context,allowed}=await requireStaffSection("reception");const data=allowed?await getReceptionData(context):null;return <StaffRedesignShell context={context} title="Staff Operations" subtitle="Reception / Rooms. Manage arrivals, departures and guest services.">{data?<StaffReceptionRedesign data={data} canManage={context.operationalAllowed.includes("reception")}/>:<LockedSection/>}</StaffRedesignShell>}
