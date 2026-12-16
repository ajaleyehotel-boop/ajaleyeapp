import type { Metadata } from "next";
import { CapitalizeTextFields } from "@/components/CapitalizeTextFields";
import "./globals.css";
import "./auth-overrides.css";
import "./dashboard.css";
import "./phone-layout.css";
export const metadata:Metadata={title:"Ajaleye Owner Portal",description:"One Property. Total Control."};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body><CapitalizeTextFields/>{children}</body></html>}
