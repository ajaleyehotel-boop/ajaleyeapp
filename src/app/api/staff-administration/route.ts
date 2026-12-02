import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizationStatus, requireManagerOperationalAccess } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";
import { deliverStaffPinLink } from "@/lib/staff-pin-reset";
import { ADMIN_DUTIES, dutyMatchesOutlet, dutyTemplate } from "@/lib/staff-administration-policy";

const headers = { "Cache-Control": "private, no-store" };
const dutyValues = ADMIN_DUTIES.map(item => item.id) as [typeof ADMIN_DUTIES[number]["id"], ...typeof ADMIN_DUTIES[number]["id"][]];
const schema = z.object({ name: z.string().trim().min(2).max(120), email: z.string().trim().email().max(180), staffId: z.string().trim().min(3).max(40), outletId: z.string().min(1), duty: z.enum(dutyValues) });

export async function GET() {
  try {
    const actor = await requireManagerOperationalAccess();
    const outlets = await prisma.outlet.findMany({ where: { propertyId: actor.propertyId }, select: { id: true, name: true, type: true }, orderBy: { name: "asc" } });
    return NextResponse.json({ outlets, duties: ADMIN_DUTIES.map(({ id, label }) => ({ id, label })) }, { headers });
  } catch (error) {
    const status = authorizationStatus(error) ?? 403;
    return NextResponse.json({ error: status === 401 ? "Unauthorized" : "Staff registration is not permitted." }, { status, headers });
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireManagerOperationalAccess();
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the staff details." }, { status: 400, headers });
    const body = parsed.data;
    const template = dutyTemplate(body.duty);
    const outlet = await prisma.outlet.findFirst({ where: { id: body.outletId, propertyId: actor.propertyId }, select: { id: true, type: true } });
    if (!template || !outlet || !dutyMatchesOutlet(body.duty, outlet.type)) return NextResponse.json({ error: "That responsibility is not valid for the selected outlet." }, { status: 400, headers });
    const staffId = body.staffId.toUpperCase();
    const email = body.email.toLowerCase();
    if (["RCP-01", "IBR-01", "LNG-01"].includes(staffId)) return NextResponse.json({ error: "That ID is reserved for a POS centre." }, { status: 400, headers });
    if (await prisma.user.findFirst({ where: { OR: [{ staffId }, { email }] }, select: { id: true } })) return NextResponse.json({ error: "The staff ID or email is already registered." }, { status: 409, headers });
    const user = await prisma.$transaction(async transaction => {
      const created = await transaction.user.create({ data: { propertyId: actor.propertyId, name: body.name, email, staffId, role: "STAFF", permissions: [...template.permissions], outlets: { create: { outletId: outlet.id } } }, select: { id: true, name: true, email: true, staffId: true } });
      await transaction.auditLog.create({ data: { propertyId: actor.propertyId, userId: actor.id === "local-owner" ? undefined : actor.id, module: "Staff Administration", action: "REGISTER_STAFF", status: "Success", entityType: "User", entityId: created.id, description: `Registered staff account ${created.staffId}`, after: { responsibility: body.duty, outletId: outlet.id, transactionVerificationRequired: true, privatePinSetupRequired: true } } });
      return created;
    }, { isolationLevel: "Serializable" });
    let emailSent = false;
    try {
      await deliverStaffPinLink({ propertyId: actor.propertyId, user, requestedByPosId: actor.id === "local-owner" ? undefined : actor.id, mode: "set" });
      emailSent = true;
    } catch { /* The account remains registered; the POS reset section can retry delivery. */ }
    return NextResponse.json({ staff: { id: user.id, name: user.name, staffId: user.staffId }, emailSent, message: emailSent ? `${user.name} was registered. A private PIN setup link was sent to their email.` : `${user.name} was registered, but the PIN setup email was not sent. Use Reset Staff PIN after email delivery is configured.` }, { status: 201, headers });
  } catch (error) {
    const status = authorizationStatus(error) ?? 500;
    return NextResponse.json({ error: status === 401 ? "Unauthorized" : status === 403 ? "Staff registration is not permitted." : "The staff account could not be registered." }, { status, headers });
  }
}
