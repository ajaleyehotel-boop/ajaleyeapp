import { OrderDebtorsTable } from "@/components/OrderDebtorsTable";
import { requireManagerOperationalAccess } from "@/lib/authorization";
import { listOrderDebtors } from "@/lib/order-debtors";

export default async function Page() {
  const { propertyId } = await requireManagerOperationalAccess("manager");
  return <main className="staff-page"><header className="staff-heading"><h1>Debtors</h1></header>
    <OrderDebtorsTable rows={await listOrderDebtors(propertyId)}/>
  </main>;
}
