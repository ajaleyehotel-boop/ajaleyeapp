import { ReservationsOverview } from "@/components/ReservationsOverview";

export default function ReservationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <ReservationsOverview searchParams={searchParams} portal="manager"/>;
}
