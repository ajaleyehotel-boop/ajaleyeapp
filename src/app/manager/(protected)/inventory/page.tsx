import { auth } from "../../../../../auth";
import { ManagerInventoryWorkspace } from "@/components/ManagerInventoryWorkspace";
import { getManagerInventoryData } from "@/lib/manager-inventory";
import {ProductPriceManager} from "@/components/ProductPriceManager";

export default async function ManagerInventoryPage(){const session=await auth();const userId=(session?.user as {id?:string}|undefined)?.id??"";const data=await getManagerInventoryData(userId);return <><ManagerInventoryWorkspace data={data}/><ProductPriceManager/></>}
