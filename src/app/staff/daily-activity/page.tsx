import { StaffDailyActivity } from "@/components/StaffDailyActivity";
import { LockedSection, StaffRedesignShell } from "@/components/StaffRedesignShell";
import { requireStaffSection } from "@/lib/staff-access";

export default async function Page() {
  const { context, allowed } = await requireStaffSection("daily-activity");
  return <StaffRedesignShell context={context} title="Daily Activity" subtitle="View today’s work and cash to hand over.">
    {allowed ? <StaffDailyActivity/> : <LockedSection/>}
  </StaffRedesignShell>;
}
