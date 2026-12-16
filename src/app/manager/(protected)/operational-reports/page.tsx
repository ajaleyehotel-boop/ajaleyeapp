import { auth } from "../../../../../auth";
import { ManagerOperationalReports } from "@/components/ManagerOperationalReports";
import { getManagerOperationalReports } from "@/lib/manager-operational-reports";
export default async function ManagerOperationalReportsPage(){const session=await auth("manager");const userId=(session?.user as {id?:string}|undefined)?.id??"";return <ManagerOperationalReports data={await getManagerOperationalReports(userId)}/>}
