import { ManagerRoomsWorkspace } from "@/components/ManagerRoomsWorkspace";
import { getManagerRoomData } from "@/lib/manager-rooms";
import {RoomConfigurationReport} from "@/components/RoomConfigurationReport";
import {RoomConfigurationEditor} from "@/components/RoomConfigurationEditor";
export default async function ManagerRoomsPage(){const data=await getManagerRoomData();return <><ManagerRoomsWorkspace data={data}/><RoomConfigurationEditor/><RoomConfigurationReport report={data.configuration}/></>}
