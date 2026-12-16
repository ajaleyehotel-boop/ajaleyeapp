import { CarWashFinancials } from "@/components/CarWashFinancials";

export default async function Page({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  return <CarWashFinancials portal="owner" range={(await searchParams).range} />;
}
