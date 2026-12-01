import {requireOwnerFinancialAccess} from "@/lib/authorization";
import {ownerHandoverAssignments} from "@/lib/owner-cash-handover-service";
import {OwnerHandoverAssignments} from "@/components/OwnerHandoverAssignments";
const money=(n:number)=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",minimumFractionDigits:2}).format(n/100);
async function load(){try{const owner=await requireOwnerFinancialAccess();return await ownerHandoverAssignments(owner)}catch{return null}}
export async function CashHandoverOversight(){
 const data=await load();if(!data)return null;return <section className="staff-panel" style={{padding:18,marginTop:18}}><h2>Cash Handover Assignments</h2><p>Assign an eligible independent manager to each submitted handover.</p><div className="table-scroll"><table style={{width:"100%",fontSize:13,textAlign:"left"}}><thead><tr>{["Reference","Cashier","POS","Submitted","Expected","Declared","Assignment","Status"].map(h=><th key={h} style={{padding:10}}>{h}</th>)}</tr></thead><tbody>{data.handovers.map(h=><tr key={h.id}><td>{h.reference}</td><td>{h.cashier}<small style={{display:"block"}}>{h.staffId}</small></td><td>{h.posPoint}</td><td>{new Date(h.submittedAt).toLocaleString("en-NG",{timeZone:"Africa/Lagos"})}</td><td>{money(h.expectedCashMinor)}</td><td>{money(h.submittedCashMinor)}</td><td>{h.assignment?.manager.name??"Unassigned"}</td><td>{h.status.replaceAll("_"," ")}</td></tr>)}</tbody></table></div><OwnerHandoverAssignments initial={data}/>{!data.handovers.length&&<p>No durable cash handovers have been submitted yet.</p>}</section>
}
