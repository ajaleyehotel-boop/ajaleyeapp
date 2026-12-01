import { auth } from "../../../../../auth";
import { ManagerPurchaseWorkspace } from "@/components/ManagerPurchaseWorkspace";
import { getManagerPurchaseData } from "@/lib/manager-purchase-requests";
export default async function ManagerPurchaseRequestsPage(){const session=await auth();const userId=(session?.user as {id?:string}|undefined)?.id??"";return <ManagerPurchaseWorkspace data={await getManagerPurchaseData(userId)}/>}
