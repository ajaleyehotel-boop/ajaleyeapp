import { auth } from "../../../../../auth";
import { ManagerStaffWorkspace } from "@/components/ManagerStaffWorkspace";
import { getManagerStaffData } from "@/lib/manager-staff";

export default async function ManagerStaffPage() {
  const session = await auth("manager");
  const userId = (session?.user as { id?: string } | undefined)?.id ?? "";
  return <ManagerStaffWorkspace data={await getManagerStaffData(userId)}/>;
}
