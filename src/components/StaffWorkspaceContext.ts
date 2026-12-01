"use client";
import { createContext } from "react";
import type { StaffContext } from "@/lib/staff-access";
export type StaffWorkspaceState={context:StaffContext;title:string;subtitle:string;path:string};
export const StaffWorkspaceContext=createContext<{publish:(state:StaffWorkspaceState)=>void;ready:boolean}|null>(null);
