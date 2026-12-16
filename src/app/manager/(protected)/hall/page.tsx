import { auth } from "../../../../../auth";
import { ManagerHallHistory } from "@/components/ManagerHallHistory";
import { ManagerHallWorkspace } from "@/components/ManagerHallWorkspace";
import { getManagerHallData } from "@/lib/manager-hall";
import {ManagerHallControls} from "@/components/ManagerHallControls";

export default async function ManagerHallPage(){const session=await auth("manager");const userId=(session?.user as {id?:string}|undefined)?.id??"";const data=await getManagerHallData(userId);return <><ManagerHallWorkspace data={data}/><ManagerHallControls bookings={data.bookings} canManage={data.canViewRate}/><ManagerHallHistory rows={data.history} connected={data.connected} showRate={data.canViewRate} now={data.asOf}/></>}
