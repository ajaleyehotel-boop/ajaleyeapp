"use client";
import { useCallback,useEffect,useMemo,useState } from "react";
import { usePathname } from "next/navigation";
import { StaffChrome } from "@/components/StaffRedesignShell";
import { StaffWorkspaceContext,type StaffWorkspaceState } from "@/components/StaffWorkspaceContext";
import { staffNavigation } from "@/lib/staff-navigation";
import { StaffTaskWorkspace } from "@/components/StaffTaskWorkspace";
export function StaffWorkspaceProvider({children}:{children:React.ReactNode}){
 const path=usePathname();const login=path==="/staff/login";const[shell,setShell]=useState<StaffWorkspaceState|null>(null);
 const publish=useCallback((next:StaffWorkspaceState)=>setShell(previous=>previous?.context===next.context&&previous.title===next.title&&previous.subtitle===next.subtitle&&previous.path===next.path?previous:next),[]);
 const ready=!!shell;const value=useMemo(()=>({publish,ready}),[publish,ready]);
 useEffect(()=>{if(login)setShell(null)},[login]);
 const changing=shell?.path!==path;const title=changing?staffNavigation.find(item=>item.href===path)?.label??"Staff Operations":shell?.title;
 return <StaffWorkspaceContext.Provider value={value}>{shell&&!login?<StaffChrome context={shell.context} title={title??shell.title} subtitle={changing?"Loading this section…":shell.subtitle}><div key={path}>{children}</div><StaffTaskWorkspace/></StaffChrome>:children}</StaffWorkspaceContext.Provider>;
}
