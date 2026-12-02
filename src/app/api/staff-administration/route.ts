import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizationStatus, requireManagerOperationalAccess } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";
import { deliverStaffPinLink } from "@/lib/staff-pin-reset";
import { ADMIN_DUTIES, dutyMatchesOutlet, dutyTemplate, staffIdCandidatesFromName } from "@/lib/staff-administration-policy";

const headers = { "Cache-Control": "private, no-store" };
const dutyValues = ADMIN_DUTIES.map(item => item.id) as [typeof ADMIN_DUTIES[number]["id"], ...typeof ADMIN_DUTIES[number]["id"][]];
const schema = z.object({ name: z.string().trim().min(2).max(120), email: z.string().trim().email().max(180), outletId: z.string().min(1), duty: z.enum(dutyValues) });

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
    const email = body.email.toLowerCase();
    const candidates = staffIdCandidatesFromName(body.name);
    if (!candidates.length) return NextResponse.json({ error: "Enter a name that can produce a two-to-five character Staff ID." }, { status: 400, headers });
    const user = await prisma.$transaction(async transaction => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ajaleye:staff-registration'))`;
      const existing = await transaction.user.findMany({ where: { OR: [{ staffId: { in: candidates } }, { email }] }, select: { staffId: true, email: true } });
      if (existing.some(user => user.email.toLowerCase() === email)) throw new Error("STAFF_EMAIL_EXISTS");
      const used = new Set(existing.map(user => user.staffId).filter((value): value is string => Boolean(value)));
      const staffId = candidates.find(candidate => !used.has(candidate));
      if (!staffId) throw new Error("STAFF_ID_EXHAUSTED");
      const created = await transaction.user.create({ data: { propertyId: actor.propertyId, name: body.name, email, staffId, role: "STAFF", permissions: [...template.permissions], outlets: { create: { outletId: outlet.id } } }, select: { id: true, name: true, email: true, staffId: true } });
      await transaction.auditLog.create({ data: { propertyId: actor.propertyId, userId: actor.id === "local-owner" ? undefined : actor.id, module: "Staff Administration", action: "REGISTER_STAFF", status: "Success", entityType: "User", entityId: created.id, description: `Registered staff account ${created.staffId}`, after: { responsibility: body.duty, outletId: outlet.id, transactionVerificationRequired: true, privatePinSetupRequired: true } } });
      return created;
    }, { isolationLevel: "Serializable" });
    let emailSent = false;
    try {
      await deliverStaffPinLink({ propertyId: actor.propertyId, user, requestedByPosId: actor.id === "local-owner" ? undefined : actor.id, mode: "set" });
      emailSent = true;
    } catch { /* The account remains registered; the POS reset section can retry delivery. */ }
    return NextResponse.json({ staff: { id: user.id, name: user.name, staffId: user.staffId }, emailSent, message: emailSent ? `${user.name} was registered with Staff ID ${user.staffId}. A private PIN setup link was sent to their email.` : `${user.name} was registered with Staff ID ${user.staffId}, but the PIN setup email was not sent. Use Reset Staff PIN after email delivery is configured.` }, { status: 201, headers });
  } catch (error) {
    if (error instanceof Error && error.message === "STAFF_EMAIL_EXISTS") return NextResponse.json({ error: "That staff email is already registered." }, { status: 409, headers });
    if (error instanceof Error && error.message === "STAFF_ID_EXHAUSTED") return NextResponse.json({ error: "A unique letters-only Staff ID could not be generated from that name. Use the employee's fuller legal name." }, { status: 409, headers });
    const status = authorizationStatus(error) ?? 500;
    return NextResponse.json({ error: status === 401 ? "Unauthorized" : status === 403 ? "Staff registration is not permitted." : "The staff account could not be registered." }, { status, headers });
  }
}
