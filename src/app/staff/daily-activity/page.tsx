import { StaffDailyActivity } from "@/components/StaffDailyActivity";
import { LockedSection, StaffRedesignShell } from "@/components/StaffRedesignShell";
import { requireStaffSection } from "@/lib/staff-access";

export default async function Page() {
  const { context, allowed } = await requireStaffSection("daily-activity");
  return <StaffRedesignShell context={context} title="My Activity & Cash" subtitle="Review your orders, payments, cash to remit and debtors.">
    {allowed ? <StaffDailyActivity/> : <LockedSection/>}
  </StaffRedesignShell>;
}
