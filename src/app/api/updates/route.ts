import {NextResponse} from "next/server";
import {authorizationStatus,AuthorizationError,requireManagerOperationalAccess,requireOwnerFinancialAccess} from "@/lib/authorization";
import {getStaffContext} from "@/lib/staff-access";
import {getKitchenContext} from "@/lib/kitchen-access";
import {kitchenEventPage,managerEventPage,ownerEventPage,staffEventPage} from "@/lib/operational-event-access";

export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store, max-age=0","Vary":"Cookie"};
export async function GET(request:Request){try{
 const url=new URL(request.url),scope=url.searchParams.get("scope"),cursor=url.searchParams.get("cursor");
 let result;
 if(scope==="staff"){const context=await getStaffContext();if(!context)throw new AuthorizationError("FORBIDDEN");result=await staffEventPage(context,cursor)}
 else if(scope==="kitchen"){const context=await getKitchenContext();if(!context)throw Error("FORBIDDEN");result=await kitchenEventPage(context,cursor)}
 else if(scope==="manager"){result=await managerEventPage(await requireManagerOperationalAccess("manager"),cursor)}
 else if(scope==="owner"){result=await ownerEventPage(await requireOwnerFinancialAccess(),cursor,"all")}
 else if(scope==="owner-operational"){result=await ownerEventPage(await requireOwnerFinancialAccess(),cursor,false)}
 else if(scope==="owner-financial"){result=await ownerEventPage(await requireOwnerFinancialAccess(),cursor,true)}
 else return NextResponse.json({error:"Invalid update scope."},{status:400,headers});
 return NextResponse.json({...result,transport:"polling",pollAfterMs:scope==="owner"?10000:5000,serverTime:new Date().toISOString()},{headers});
 }catch(error){const status=authorizationStatus(error)??503;return NextResponse.json({error:status===503?"Updates are temporarily unavailable.":"Updates are unavailable for this account."},{status,headers})}}
