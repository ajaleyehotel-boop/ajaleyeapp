import { OrderCorrectionsReview } from "@/components/OrderCorrectionsReview";
import { auth } from "../../../../../auth";
import { ManagerOrdersWorkspace } from "@/components/ManagerOrdersWorkspace";
import { getManagerOrders } from "@/lib/manager-orders";

export default async function ManagerOrdersPage(){
  const session=await auth("manager");
  const userId=(session?.user as {id?:string}|undefined)?.id??"";
  const data=await getManagerOrders(userId);
  return <><ManagerOrdersWorkspace orders={data.orders} connected={data.connected}/><OrderCorrectionsReview portal="manager"/></>;
}
