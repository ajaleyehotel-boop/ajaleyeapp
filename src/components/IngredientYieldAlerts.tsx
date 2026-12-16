import Link from "next/link";
import {requireManagerOperationalAccess} from "@/lib/authorization";
import {prisma} from "@/lib/prisma";

export async function IngredientYieldAlerts(){
  const {propertyId}=await requireManagerOperationalAccess();
  const alerts=await prisma.notification.findMany({
    where:{propertyId,entityType:"IngredientYield",userId:null},orderBy:{createdAt:"desc"},take:10,
    select:{id:true,title:true,body:true,createdAt:true},
  }).catch(()=>[]);
  return <section className="stock-panel">
    <h2>Kitchen portion alerts</h2>
    {alerts.length?<ul>{alerts.map(alert=><li key={alert.id}><strong>{alert.title}</strong><p>{alert.body}</p>
      <small>{alert.createdAt.toLocaleString("en-GB",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"Africa/Lagos"})}</small></li>)}</ul>
      :<p>No portion alerts recorded.</p>}
    <Link href="/manager/inventory">View inventory balances</Link>
  </section>;
}
