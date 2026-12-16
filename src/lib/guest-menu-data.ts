import "server-only";
import { saleProductFilter } from "@/lib/stock-units";
import { prisma } from "@/lib/prisma";

export async function getGuestMenu(propertyId: string) {
  const products = await prisma.product.findMany({
    where: { propertyId, active: true, ...saleProductFilter, productionClass: { not: null } },
    select: { id: true, name: true, category: true, productionClass: true, priceMinor: true },
    orderBy: [{ category: "asc" }, { name: "asc" }],
  });
  return products.map((product) => ({ ...product, priceMinor: Number(product.priceMinor) }));
}
