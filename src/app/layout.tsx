import type { Metadata } from "next";
import "./globals.css";
import "./auth-overrides.css";
import "./dashboard.css";
export const metadata:Metadata={title:"Ajaleye Owner Portal",description:"One Property. Total Control."};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}
