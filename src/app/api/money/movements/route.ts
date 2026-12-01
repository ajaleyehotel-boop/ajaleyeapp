import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authorizationStatus, requireOwnerFinancialAccess } from "@/lib/authorization";

const schema = z.object({ idempotencyKey: z.string().uuid(), outletId: z.string().min(1), type: z.enum(["CASH_DEPOSIT", "TILL_TRANSFER", "BANK_DEPOSIT", "CASH_WITHDRAWAL"]), fromLocation: z.string().trim().min(2).max(100), toLocation: z.string().trim().min(2).max(100), amountMinor: z.number().int().positive(), note: z.string().trim().max(500).optional() });

export async function POST(request: Request) {
  let user;
  try { user = await requireOwnerFinancialAccess(); }
  catch (error) { const status = authorizationStatus(error) ?? 403; return NextResponse.json({ error: status === 401 ? "Unauthorized" : "Forbidden" }, { status }); }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the movement details.", details: parsed.error.flatten() }, { status: 400 });
  try {
    const existing = await prisma.cashMovement.findUnique({ where: { idempotencyKey: parsed.data.idempotencyKey } });
    if (existing) return NextResponse.json({ id: existing.id, reference: existing.reference, duplicate: true });
    const outlet = await prisma.outlet.findFirst({ where: { id: parsed.data.outletId, propertyId: user.propertyId }, select: { id: true, name: true } });
    if (!outlet) return NextResponse.json({ error: "Outlet not found." }, { status: 404 });
    const reference = `MOV-${randomUUID().split("-")[0].toUpperCase()}`;
    const movement = await prisma.$transaction(async (tx) => {
      const row = await tx.cashMovement.create({ data: { ...parsed.data, reference, staffId: user.id, status: "COMPLETED", completedAt: new Date() } });
      await tx.auditLog.create({ data: { propertyId: user.propertyId, userId: user.id, module: "Money Control", action: parsed.data.type, status: "Success", entityType: "CashMovement", entityId: row.id, description: `${reference}: ${parsed.data.fromLocation} to ${parsed.data.toLocation}`, after: { reference, amountMinor: String(parsed.data.amountMinor), outlet: outlet.name } } });
      return row;
    }, { isolationLevel: "Serializable" });
    return NextResponse.json({ id: movement.id, reference: movement.reference }, { status: 201 });
  } catch { return NextResponse.json({ error: "The movement could not be recorded. No ledger entry was saved." }, { status: 500 }); }
}
