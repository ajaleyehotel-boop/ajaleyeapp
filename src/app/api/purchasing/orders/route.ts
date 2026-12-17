import { barServiceOutletOptions, isBarService } from "@/lib/service-location-label";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authorizationStatus, requireOwnerFinancialAccess } from "@/lib/authorization";
import { isCartonUnit, sharedInventoryStores } from "@/lib/stock-units";

const orderSchema = z.object({
  idempotencyKey: z.string().uuid(), outletId: z.string().min(1), supplierId: z.string().min(1),
  expectedDeliveryAt: z.string().datetime(), priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]),
  currency: z.literal("NGN"), notes: z.string().trim().max(1000).optional(), action: z.enum(["draft", "submit"]),
  items: z.array(z.object({ productId: z.string().min(1), purchaseUnit: z.string().trim().min(1).max(40), packSize: z.string().trim().max(80).optional(), quantity: z.number().positive().max(100000), estimatedUnitCostMinor: z.number().int().min(0) })).min(1).max(100),
});

export async function GET() {
  try {
    const owner = await requireOwnerFinancialAccess();
    const [outlets, suppliers, products, orders] = await Promise.all([
      prisma.outlet.findMany({ where: { propertyId: owner.propertyId }, select: { id: true, name: true, type: true, code: true }, orderBy: { id: "asc" } }),
      prisma.supplier.findMany({ where: { propertyId: owner.propertyId, active: true }, select: { id: true, name: true, email: true, phone: true }, orderBy: { name: "asc" } }),
      prisma.product.findMany({ where: { propertyId: owner.propertyId, active: true }, select: { id: true, name: true, category: true }, orderBy: { name: "asc" } }),
      prisma.purchaseOrder.findMany({ where: { propertyId: owner.propertyId }, take: 10, orderBy: { createdAt: "desc" }, select: { id: true, reference: true, status: true, totalMinor: true, createdAt: true, supplier: { select: { name: true } }, outlet: { select: { name: true } }, _count: { select: { items: true } } } }),
    ]);
    return NextResponse.json({ connected: true, staff: { id: owner.id, name: owner.name }, outlets: barServiceOutletOptions(outlets), suppliers, products, orders: orders.map(order => ({ ...order, totalMinor: Number(order.totalMinor) })) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const status = authorizationStatus(error);
    if (status) return NextResponse.json({ error: status === 401 ? "Unauthorized" : "Forbidden" }, { status });
    return NextResponse.json({ connected: false, error: "Purchasing is unavailable.", staff: null, outlets: [], suppliers: [], products: [], orders: [] }, { status: 503 });
  }
}

export async function POST(request: Request) {
  let owner;
  try { owner = await requireOwnerFinancialAccess(); }
  catch (error) { const status = authorizationStatus(error) ?? 403; return NextResponse.json({ error: status === 401 ? "Unauthorized" : "Forbidden" }, { status }); }
  const parsed = orderSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the purchase-order details and items." }, { status: 400 });
  try {
    const prior = await prisma.purchaseOrder.findFirst({ where: { idempotencyKey: parsed.data.idempotencyKey, propertyId: owner.propertyId }, select: { id: true, reference: true, status: true } });
    if (prior) return NextResponse.json({ ...prior, duplicate: true });
    const data = parsed.data;
    const result = await prisma.$transaction(async tx => {
      const [outlets, supplier, products] = await Promise.all([
        tx.outlet.findMany({ where: { propertyId: owner.propertyId }, select: { id: true, type: true, code: true }, orderBy: { id: "asc" } }),
        tx.supplier.findFirst({ where: { id: data.supplierId, propertyId: owner.propertyId, active: true } }),
        tx.product.findMany({ where: { propertyId: owner.propertyId, id: { in: data.items.map(item => item.productId) } }, select: { id: true, productionClass: true } }),
      ]);
      const outlet = sharedInventoryStores(outlets).find(item=>item.id===data.outletId);
      if (!outlet || !supplier || products.length !== new Set(data.items.map(item => item.productId)).size) throw new Error("INVALID_REFERENCE");
      const productTypes = new Map(products.map(item=>[item.id,item.productionClass]));
      if(data.items.some(item=>isCartonUnit(item.purchaseUnit)&&productTypes.get(item.productId)!=="DRINK"))throw new Error("INVALID_CARTON");
      if(isBarService(outlet.type)&&data.items.some(item=>productTypes.get(item.productId)!=="DRINK"))throw new Error("INVALID_BAR");
      const total = data.items.reduce((sum, item) => sum + Math.round(item.estimatedUnitCostMinor * item.quantity), 0);
      const reference = `PO-${new Date().getFullYear()}-${randomUUID().slice(0, 6).toUpperCase()}`;
      const status = data.action === "submit" ? "PENDING_APPROVAL" : "DRAFT";
      const order = await tx.purchaseOrder.create({ data: { reference, idempotencyKey: data.idempotencyKey, propertyId: owner.propertyId, outletId: outlet.id, supplierId: supplier.id, requestedById: owner.id, expectedDeliveryAt: new Date(data.expectedDeliveryAt), priority: data.priority, currency: data.currency, notes: data.notes || null, status, totalMinor: total, items: { create: data.items.map(item => ({ ...item, packSize: item.packSize || null, estimatedTotalMinor: Math.round(item.estimatedUnitCostMinor * item.quantity) })) } }, select: { id: true, reference: true, status: true } });
      await tx.auditLog.create({ data: { propertyId: owner.propertyId, userId: owner.id, module: "Purchasing", action: data.action === "submit" ? "SUBMIT_PURCHASE_ORDER" : "SAVE_PURCHASE_ORDER_DRAFT", status: "Success", entityType: "PurchaseOrder", entityId: order.id, description: `${order.reference} created for ${supplier.name} with ${data.items.length} item(s)` } });
      if (data.action === "submit") await tx.notification.create({ data: { propertyId: owner.propertyId, outletId: outlet.id, userId: owner.id, type: "APPROVAL", title: `${order.reference} needs approval`, body: `${supplier.name} · ${data.items.length} item(s)`, entityType: "PurchaseOrder", entityId: order.id } });
      return order;
    }, { isolationLevel: "Serializable" });
    return NextResponse.json(result, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const message=error instanceof Error?error.message:"";
    if(message==="INVALID_CARTON")return NextResponse.json({error:"Cartons are for drink purchases only."},{status:400});
    if(message==="INVALID_BAR")return NextResponse.json({error:"The shared Bar inventory accepts drinks only."},{status:400});
    return NextResponse.json({ error: "The purchase order could not be saved. No purchasing record was created." }, { status: 500 });
  }
}
