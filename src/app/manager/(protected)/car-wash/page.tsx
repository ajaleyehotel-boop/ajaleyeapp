import type { Metadata } from "next";
import { CarWashPage } from "@/components/CarWashPage";

export const metadata: Metadata = { title: "Ajaleye Car Wash" };

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  return <CarWashPage portal="manager" showHandover={(await searchParams).view === "handover"} />;
}
