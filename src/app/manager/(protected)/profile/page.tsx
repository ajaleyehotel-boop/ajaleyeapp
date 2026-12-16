import { auth } from "../../../../../auth";
import { ManagerProfileWorkspace } from "@/components/ManagerProfileWorkspace";
import { getManagerProfile } from "@/lib/manager-profile";
export default async function ManagerProfilePage(){const session=await auth("manager");const userId=(session?.user as {id?:string}|undefined)?.id??"";return <ManagerProfileWorkspace data={await getManagerProfile(userId)}/>}
