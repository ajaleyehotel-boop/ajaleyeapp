import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDashboardData } from "@/lib/dashboard";
import { authorizationStatus } from "@/lib/authorization";

const query=z.object({range:z.enum(["today","yesterday","week","month","custom"]).default("today"),from:z.coerce.date().optional(),to:z.coerce.date().optional()}).refine(v=>v.range!=="custom"||(v.from&&v.to),"Custom range requires from and to");
export async function GET(request:NextRequest){
 const parsed=query.safeParse(Object.fromEntries(request.nextUrl.searchParams));
 if(!parsed.success)return NextResponse.json({error:"Invalid dashboard range."},{status:400});
 try{
  const data=await getDashboardData(parsed.data.range,parsed.data.from,parsed.data.to);
  return NextResponse.json(data,{headers:{"Cache-Control":"private, no-store"}});
 }catch(error){const status=authorizationStatus(error);if(status)return NextResponse.json({error:status===401?"Unauthorized":"Forbidden"},{status,headers:{"Cache-Control":"private, no-store"}});return NextResponse.json({error:"Dashboard data is unavailable."},{status:503});}
}
