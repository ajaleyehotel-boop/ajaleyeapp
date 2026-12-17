import { OrderCorrectionsReview } from "@/components/OrderCorrectionsReview";
import { ApprovalsWorkspace } from "@/components/ApprovalsWorkspace";
import { StaffOwnerOversight } from "@/components/StaffOwnerOversight";
export default function ApprovalsPage(){return <main className="approvals-page"><header className="approvals-heading"><span>Governance & control</span><h1>Approvals & Exceptions</h1><p>Review purchase orders, handle operational exceptions and preserve every decision.</p></header><OrderCorrectionsReview portal="owner"/><ApprovalsWorkspace/><StaffOwnerOversight/></main>}
