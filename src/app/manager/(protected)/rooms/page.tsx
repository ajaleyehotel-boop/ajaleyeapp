import { ManagerRoomsWorkspace } from "@/components/ManagerRoomsWorkspace";
import { getManagerRoomData } from "@/lib/manager-rooms";
import {RoomConfigurationReport} from "@/components/RoomConfigurationReport";
export default async function ManagerRoomsPage(){const data=await getManagerRoomData();return <><ManagerRoomsWorkspace data={data}/><RoomConfigurationReport report={data.configuration}/></>}
