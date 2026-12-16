import { auth } from "../../../../../auth";
import { ManagerClarificationsWorkspace } from "@/components/ManagerClarificationsWorkspace";
import { getManagerClarifications } from "@/lib/manager-clarifications";
import { IngredientYieldAlerts } from "@/components/IngredientYieldAlerts";
export default async function ManagerClarificationsPage(){const session=await auth("manager");const userId=(session?.user as {id?:string}|undefined)?.id??"";return <><IngredientYieldAlerts/><ManagerClarificationsWorkspace data={await getManagerClarifications(userId)}/></>}
