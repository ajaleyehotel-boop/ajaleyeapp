import { auth } from "../../../../../auth";
import { ManagerHallWorkspace } from "@/components/ManagerHallWorkspace";
import { getManagerHallData } from "@/lib/manager-hall";
import {ManagerHallControls} from "@/components/ManagerHallControls";

export default async function ManagerHallPage(){const session=await auth();const userId=(session?.user as {id?:string}|undefined)?.id??"";const data=await getManagerHallData(userId);return <><ManagerHallWorkspace data={data}/><ManagerHallControls bookings={data.bookings}/></>}
