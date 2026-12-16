import type { Metadata } from "next";
import { CarWashPage } from "@/components/CarWashPage";
import { StaffWorkspaceProvider } from "@/components/StaffWorkspaceProvider";

export const metadata: Metadata = { title: "Ajaleye Car Wash", manifest: "/car-wash.webmanifest" };

export default function Page() {
  return <StaffWorkspaceProvider><CarWashPage portal="staff"/></StaffWorkspaceProvider>;
}
