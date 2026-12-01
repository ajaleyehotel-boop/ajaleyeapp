import Link from "next/link";
import { ArrowLeft,ListChecks } from "lucide-react";
import { PurchaseOrderForm } from "@/components/PurchaseOrderForm";
export default function PurchasingPage(){return <main className="purchasing-page"><header className="inventory-heading"><div><Link href="/owner/dashboard"><ArrowLeft/></Link><span>Purchasing & suppliers</span><h1>Create Purchase Order</h1><p>Request stock from a supplier for approval and ordering.</p></div><a className="view-stock" href="#recent-orders"><ListChecks/> View Purchase Orders</a></header><PurchaseOrderForm/></main>}
