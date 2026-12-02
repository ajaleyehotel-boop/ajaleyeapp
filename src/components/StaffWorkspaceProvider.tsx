"use client";
import { useCallback,useMemo,useState } from "react";
import { usePathname } from "next/navigation";
import { StaffChrome } from "@/components/StaffRedesignShell";
import { StaffWorkspaceContext,type StaffWorkspaceState } from "@/components/StaffWorkspaceContext";
import { staffNavigation } from "@/lib/staff-navigation";
import { StaffTaskWorkspace } from "@/components/StaffTaskWorkspace";
export function StaffWorkspaceProvider({children}:{children:React.ReactNode}){
 const path=usePathname();const login=path==="/staff/login";const[shell,setShell]=useState<StaffWorkspaceState|null>(null);
 const publish=useCallback((next:StaffWorkspaceState)=>setShell(previous=>previous?.context===next.context&&previous.title===next.title&&previous.subtitle===next.subtitle&&previous.path===next.path?previous:next),[]);
 const activeShell=!login&&shell?.path===path?shell:null;const ready=!!activeShell;const value=useMemo(()=>({publish,ready}),[publish,ready]);
 const title=staffNavigation.find(item=>item.href===path)?.label??activeShell?.title;
 return <StaffWorkspaceContext.Provider value={value}>{activeShell?<StaffChrome context={activeShell.context} title={title??activeShell.title} subtitle={activeShell.subtitle}><div key={path}>{children}</div><StaffTaskWorkspace/></StaffChrome>:children}</StaffWorkspaceContext.Provider>;
}
