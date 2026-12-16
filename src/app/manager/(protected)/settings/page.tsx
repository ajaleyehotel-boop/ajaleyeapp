import { auth } from "../../../../../auth";
import { ManagerSettingsWorkspace } from "@/components/ManagerSettingsWorkspace";
import { getManagerProfile } from "@/lib/manager-profile";

export default async function ManagerSettingsPage(){
  const session=await auth("manager");
  const userId=(session?.user as {id?:string}|undefined)?.id??"";
  return <ManagerSettingsWorkspace data={await getManagerProfile(userId)}/>;
}
