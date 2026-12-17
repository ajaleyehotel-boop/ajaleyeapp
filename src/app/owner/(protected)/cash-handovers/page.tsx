import { StaffCashHandoverReport } from "@/components/StaffCashHandoverReport";
import { requireOwnerFinancialAccess } from "@/lib/authorization";
import { cashHandoverReport, type CashHandoverParams } from "@/lib/staff-cash-handover-report";

export default async function OwnerCashHandoversPage({ searchParams }: { searchParams: Promise<CashHandoverParams> }) {
  const owner = await requireOwnerFinancialAccess();
  const report = await cashHandoverReport(owner.propertyId, await searchParams);
  return <main className="money-page">
    <header className="money-heading"><h1>Cash Handovers</h1></header>
    <div className="money-panel"><StaffCashHandoverReport key={JSON.stringify([report.filter, report.selectedStaff])} report={report}/></div>
  </main>;
}
