import { AssetRegister } from "@/components/AssetRegister";
import { requireOwnerFinancialAccess } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";

export default async function AssetsPage() {
  const owner = await requireOwnerFinancialAccess();
  const balances = await prisma.assetBalance.findMany({
    where: { asset: { propertyId: owner.propertyId } },
    select: {
      id: true, assetId: true, version: true, location: true, condition: true, quantity: true,
      asset: { select: { archivedAt: true, name: true, category: true, unit: true, tag: true, notes: true } },
    },
    orderBy: [{ asset: { name: "asc" } }, { location: "asc" }, { condition: "asc" }],
  });
  return <AssetRegister entries={balances.map(entry => ({ ...entry, asset: { ...entry.asset, archivedAt: entry.asset.archivedAt?.toISOString() ?? null } }))}/>;
}
