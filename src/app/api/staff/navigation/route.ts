import { NextResponse } from "next/server";
import { getStaffContext } from "@/lib/staff-access";
export async function GET(){const context=await getStaffContext();if(!context)return NextResponse.json({allowed:[]},{status:401});return NextResponse.json({allowed:context.allowed,activeShift:Boolean(context.shift),clarifications:context.clarifications},{headers:{"Cache-Control":"no-store"}})}
