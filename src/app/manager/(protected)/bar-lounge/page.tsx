import { auth } from "../../../../../auth";
import { ManagerBarLoungeWorkspace } from "@/components/ManagerBarLoungeWorkspace";
import { getManagerBarLoungeData } from "@/lib/manager-bar-lounge";

export default async function ManagerBarLoungePage(){const session=await auth("manager");const userId=(session?.user as {id?:string}|undefined)?.id??"";const data=await getManagerBarLoungeData(userId);return <ManagerBarLoungeWorkspace data={data}/>}
