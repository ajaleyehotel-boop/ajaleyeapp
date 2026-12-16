import { auth } from "../../../../../auth";
import { ManagerAuditWorkspace } from "@/components/ManagerAuditWorkspace";
import { getManagerAuditData } from "@/lib/manager-audit";
export default async function ManagerAuditPage(){const session=await auth("manager");const userId=(session?.user as {id?:string}|undefined)?.id??"";return <ManagerAuditWorkspace data={await getManagerAuditData(userId)}/>}
