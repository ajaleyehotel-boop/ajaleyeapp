import { CarWashFinancials } from "@/components/CarWashFinancials";

export default async function Page({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  return <CarWashFinancials portal="manager" range={(await searchParams).range} />;
}
