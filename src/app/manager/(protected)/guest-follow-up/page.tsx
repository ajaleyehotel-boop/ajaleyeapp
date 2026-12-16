import { auth } from "../../../../../auth";
import { ManagerGuestFollowupWorkspace } from "@/components/ManagerGuestFollowupWorkspace";
import { getManagerGuestFollowup } from "@/lib/manager-guest-followup";
export default async function ManagerGuestFollowupPage(){const session=await auth("manager");const userId=(session?.user as {id?:string}|undefined)?.id??"";return <ManagerGuestFollowupWorkspace data={await getManagerGuestFollowup(userId)}/>}
