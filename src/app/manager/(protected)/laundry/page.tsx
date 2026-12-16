import { auth } from "../../../../../auth";
import { ManagerLaundryWorkspace } from "@/components/ManagerLaundryWorkspace";
import { getManagerLaundryData } from "@/lib/manager-laundry";

export default async function ManagerLaundryPage(){const session=await auth("manager");const userId=(session?.user as {id?:string}|undefined)?.id??"";const data=await getManagerLaundryData(userId);return <ManagerLaundryWorkspace data={data} asOf={data.asOf}/>}
