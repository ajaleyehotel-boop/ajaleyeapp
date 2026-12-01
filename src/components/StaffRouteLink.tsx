"use client";
import Link,{useLinkStatus} from "next/link";
import { useState } from "react";
function PendingMark(){const{pending}=useLinkStatus();return <span className={`staff-link-pending${pending?" active":""}`} aria-hidden="true"/>}
export function StaffRouteLink({children,onMouseEnter,onFocus,...props}:React.ComponentProps<typeof Link>){const[intent,setIntent]=useState(false);return <Link {...props} prefetch={intent?true:null} onMouseEnter={event=>{setIntent(true);onMouseEnter?.(event)}} onFocus={event=>{setIntent(true);onFocus?.(event)}}>{children}<PendingMark/></Link>}
