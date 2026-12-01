import { auth } from "../../../../../auth";
import { ManagerClarificationsWorkspace } from "@/components/ManagerClarificationsWorkspace";
import { getManagerClarifications } from "@/lib/manager-clarifications";
export default async function ManagerClarificationsPage(){const session=await auth();const userId=(session?.user as {id?:string}|undefined)?.id??"";return <ManagerClarificationsWorkspace data={await getManagerClarifications(userId)}/>}
