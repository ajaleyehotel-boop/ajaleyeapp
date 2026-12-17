import { barServiceOutletOptions } from "@/lib/service-location-label";
import { saleProductFilter } from "@/lib/stock-units";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authorizationStatus, requireOwnerFinancialAccess } from "@/lib/authorization";

export async function GET() {
  try {
    const user = await requireOwnerFinancialAccess();
    const [outlets, products] = await Promise.all([
      prisma.outlet.findMany({ where: { propertyId: user.propertyId }, select: { id: true, name: true, type: true, code: true }, orderBy: { name: "asc" } }),
      prisma.product.findMany({ where: { propertyId: user.propertyId, active: true, ...saleProductFilter }, select: { id: true, name: true, sku: true, category: true, priceMinor: true }, orderBy: { name: "asc" } }),
    ]);
    return NextResponse.json({ connected: true, staff: { id: user.id, name: user.name }, outlets: barServiceOutletOptions(outlets), products: products.map((product) => ({ ...product, priceMinor: Number(product.priceMinor) })) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const status = authorizationStatus(error);
    if (status) return NextResponse.json({ error: status === 401 ? "Unauthorized" : "Forbidden" }, { status });
    return NextResponse.json({ connected: false, staff: null, outlets: [], products: [], error: "Connect PostgreSQL and apply the migrations to record sales." }, { status: 503 });
  }
}
