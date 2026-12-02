import type { Metadata } from "next";
import { KitchenBoard } from "@/components/KitchenBoard";
import { KitchenShell } from "@/components/KitchenShell";
import { LivePortalUpdates } from "@/components/LivePortalUpdates";
import { requireKitchenContext } from "@/lib/kitchen-access";
import { getKitchenBoard } from "@/lib/kitchen-board";
import { prisma } from "@/lib/prisma";

export const metadata: Metadata = { title: "Kitchen Board" };
export const dynamic = "force-dynamic";

export default async function KitchenBoardPage() {
  const context = await requireKitchenContext();
  const [tickets, products] = await Promise.all([
    getKitchenBoard(context.station.propertyId),
    prisma.product.findMany({
      where: { propertyId: context.station.propertyId, active: true, productionClass: "FOOD" },
      select: { id: true, name: true },
      orderBy: [{ category: "asc" }, { name: "asc" }],
    }),
  ]);
  return <KitchenShell context={context}>
    <LivePortalUpdates scope="kitchen"/>
    <KitchenBoard tickets={tickets} products={products}/>
  </KitchenShell>;
}
