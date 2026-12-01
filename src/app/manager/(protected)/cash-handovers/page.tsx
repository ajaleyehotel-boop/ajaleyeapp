import { ManagerCashWorkspace } from "@/components/ManagerCashWorkspace";
import { getManagerCashHandovers } from "@/lib/manager-cash-handovers";
export default async function ManagerCashHandoversPage(){return <ManagerCashWorkspace data={await getManagerCashHandovers()}/>}
