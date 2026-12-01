import { auth } from "../../../../../auth";
import { ManagerStaffWorkspace } from "@/components/ManagerStaffWorkspace";
import { getManagerStaffData } from "@/lib/manager-staff";
import { StaffAdministration } from "@/components/StaffAdministration";
export default async function ManagerStaffPage(){const session=await auth();const userId=(session?.user as {id?:string}|undefined)?.id??"";return <><style>{`.manager-staff-page .mt-actions{display:none}`}</style><StaffAdministration/><ManagerStaffWorkspace data={await getManagerStaffData(userId)}/></>}
