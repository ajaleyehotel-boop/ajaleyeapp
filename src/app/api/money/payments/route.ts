import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authorizationStatus, requireOwnerFinancialAccess } from "@/lib/authorization";

const schema = z.object({ paymentId: z.string().min(1), action: z.enum(["VERIFY", "SETTLE"]) });

export async function PATCH(request: Request) {
  let user;
  try { user = await requireOwnerFinancialAccess(); }
  catch (error) { const status = authorizationStatus(error) ?? 403; return NextResponse.json({ error: status === 401 ? "Unauthorized" : "Forbidden" }, { status }); }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid payment action." }, { status: 400 });
  try {
    const payment = await prisma.payment.findFirst({ where: { id: parsed.data.paymentId, outlet: { propertyId: user.propertyId } }, include: { outlet: { select: { name: true } } } });
    if (!payment) return NextResponse.json({ error: "Payment not found." }, { status: 404 });
    if (["FAILED", "VOIDED", "REFUNDED"].includes(payment.status)) return NextResponse.json({ error: "This payment cannot be verified or settled." }, { status: 409 });
    const status = parsed.data.action === "VERIFY" ? "VERIFIED" : "SETTLED";
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.payment.update({ where: { id: payment.id }, data: { status, ...(status === "VERIFIED" ? { verifiedAt: new Date() } : { settledAt: new Date(), verifiedAt: payment.verifiedAt ?? new Date() }) } });
      await tx.auditLog.create({ data: { propertyId: user.propertyId, userId: user.id, module: "Money Control", action: `PAYMENT_${status}`, status: "Success", entityType: "Payment", entityId: payment.id, description: `${payment.reference} marked ${status.toLowerCase()} for ${payment.outlet.name}`, before: { status: payment.status }, after: { status } } });
      return row;
    });
    return NextResponse.json({ id: updated.id, status: updated.status });
  } catch { return NextResponse.json({ error: "The payment could not be updated." }, { status: 500 }); }
}
