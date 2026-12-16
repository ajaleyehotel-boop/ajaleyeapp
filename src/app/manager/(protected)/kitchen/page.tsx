import { auth } from "../../../../../auth";
import { ManagerKitchenWorkspace } from "@/components/ManagerKitchenWorkspace";
import { getManagerKitchenData } from "@/lib/manager-kitchen";

export default async function ManagerKitchenPage(){const session=await auth("manager");const userId=(session?.user as {id?:string}|undefined)?.id??"";const data=await getManagerKitchenData(userId);return <ManagerKitchenWorkspace data={data}/>}
