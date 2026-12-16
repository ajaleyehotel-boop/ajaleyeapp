import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizationStatus, requireManagerOperationalAccess } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";
import { deliverStaffPinLink } from "@/lib/staff-pin-reset";
import { staffPinEmailIsConfigured } from "@/lib/staff-pin-email";
import { readPasswordRequest } from "@/lib/password-request";
import { isAuthorizedOwnerEmail } from "@/lib/owner-access";
import { ADMIN_DUTIES, dutyMatchesOutlet, dutyTemplate, staffIdCandidatesFromName } from "@/lib/staff-administration-policy";

const headers = { "Cache-Control": "private, no-store" };
const dutyValues = ADMIN_DUTIES.map(item => item.id) as [typeof ADMIN_DUTIES[number]["id"], ...typeof ADMIN_DUTIES[number]["id"][]];
const assignmentSchema = z.object({ outletId: z.string().min(1), duty: z.enum(dutyValues) });
const schema = z.object({
  name: z.string().trim().min(2).max(120), email: z.string().trim().email().max(180),
}).and(z.union([z.object({ assignments: z.array(assignmentSchema).min(1).max(24) }), assignmentSchema]));
const employeeTarget = z.object({ userId: z.string().min(1).max(120) }).strict();
const employeeScope = (id: string, propertyId: string) => ({
  id, propertyId, role: "STAFF" as const, active: true,
  NOT: { permissions: { hasSome: ["pos.login", "kitchen.station", "car-wash.station"] } },
  OR: [{ staffId: null }, { staffId: { notIn: ["RCP-01", "IBR-01", "LNG-01", "KIT-01", "CWS-01"] } }],
});

export async function GET() {
  try {
    const actor = await requireManagerOperationalAccess();
    const outlets = await prisma.outlet.findMany({ where: { propertyId: actor.propertyId }, select: { id: true, name: true, type: true }, orderBy: { name: "asc" } });
    return NextResponse.json({ outlets, emailAvailable: staffPinEmailIsConfigured(), duties: ADMIN_DUTIES.map(({ id, label }) => ({ id, label })) }, { headers });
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
    const assignments = "assignments" in body ? body.assignments : [{ outletId: body.outletId, duty: body.duty }];
    const hasKitchen = assignments.some(({duty})=>duty==="KITCHEN");
    if (hasKitchen && assignments.some(({duty})=>duty!=="KITCHEN")) {
      return NextResponse.json({ error: "Kitchen employees can only be assigned Kitchen duties." }, { status: 400, headers });
    }
    const outletIds = [...new Set(assignments.map(({outletId})=>outletId))];
    const outlets = await Promise.all(outletIds.map(id=>prisma.outlet.findFirst({
      where:{id,propertyId:actor.propertyId},select:{id:true,type:true},
    })));
    const outletTypes = new Map(outletIds.map((id,index)=>[id,outlets[index]?.type]));
    if (assignments.some(({duty,outletId})=>!dutyMatchesOutlet(duty,outletTypes.get(outletId)??"")||!outletTypes.get(outletId))) {
      return NextResponse.json({ error: "A duty is unavailable for its selected service area." }, { status: 400, headers });
    }
    const permissions = [...new Set(assignments.flatMap(({duty})=>dutyTemplate(duty)?.permissions??[]))];
    const email = body.email.toLowerCase();
    if (isAuthorizedOwnerEmail(email)) return NextResponse.json({ error: "This address is reserved for owner access. Enter the employee's own email." }, { status: 409, headers });
    const candidates = staffIdCandidatesFromName(body.name);
    if (!candidates.length) return NextResponse.json({ error: "Enter a name that can produce a two-to-five character Staff ID." }, { status: 400, headers });
    const user = await prisma.$transaction(async transaction => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ajaleye:staff-registration'))`;
      const existing = await transaction.user.findMany({ where: { OR: [{ staffId: { in: candidates } }, { email }] }, select: { staffId: true, email: true } });
      if (existing.some(user => user.email.toLowerCase() === email)) throw new Error("STAFF_EMAIL_EXISTS");
      const used = new Set(existing.map(user => user.staffId).filter((value): value is string => Boolean(value)));
      const staffId = candidates.find(candidate => !used.has(candidate));
      if (!staffId) throw new Error("STAFF_ID_EXHAUSTED");
      const created = await transaction.user.create({ data: { propertyId: actor.propertyId, name: body.name, email, staffId, role: "STAFF", permissions, outlets: { create: outletIds.length===1?{outletId:outletIds[0]}:outletIds.map(outletId=>({outletId})) } }, select: { id: true, name: true, email: true, staffId: true } });
      await transaction.auditLog.create({ data: { propertyId: actor.propertyId, userId: actor.id === "local-owner" ? undefined : actor.id, module: "Staff Administration", action: "REGISTER_STAFF", status: "Success", entityType: "User", entityId: created.id, description: `Registered staff account ${created.staffId}`, after: { assignments, transactionVerificationRequired: true, privatePinSetupRequired: true } } });
      return created;
    }, { isolationLevel: "Serializable" });
    let emailSent = false;
    try {
      await deliverStaffPinLink({ propertyId: actor.propertyId, user, requestedByPosId: actor.id === "local-owner" ? undefined : actor.id, mode: "set" });
      emailSent = true;
    } catch { /* The account remains registered; the POS reset section can retry delivery. */ }
    return NextResponse.json({ staff: { id: user.id, name: user.name, staffId: user.staffId }, emailSent, message: emailSent ? `${user.name} was registered with Staff ID ${user.staffId}. A private PIN setup link was sent to their email.` : `${user.name} was saved with Staff ID ${user.staffId}. The PIN email was not sent. Use Send PIN Setup in the staff directory once email delivery is available.` }, { status: 201, headers });
  } catch (error) {
    if (error instanceof Error && error.message === "STAFF_EMAIL_EXISTS") return NextResponse.json({ error: "That staff email is already registered." }, { status: 409, headers });
    if (error instanceof Error && error.message === "STAFF_ID_EXHAUSTED") return NextResponse.json({ error: "A unique letters-only Staff ID could not be generated from that name. Use the employee's fuller legal name." }, { status: 409, headers });
    const status = authorizationStatus(error) ?? 500;
    return NextResponse.json({ error: status === 401 ? "Unauthorized" : status === 403 ? "Staff registration is not permitted." : "The staff account could not be registered." }, { status, headers });
  }
}

export async function DELETE(request: Request) {
  try {
    const actor = await requireManagerOperationalAccess();
    const parsed = employeeTarget.safeParse(await readPasswordRequest(request));
    if (!parsed.success) return NextResponse.json({ error: "Choose an employee to revoke." }, { status: 400, headers });
    const { userId } = parsed.data;
    const revoked = await prisma.$transaction(async tx => {
      const result = await tx.user.updateMany({
        where: employeeScope(userId, actor.propertyId),
        data: {
          active: false, passwordHash: null, passwordChangeRequired: true, passwordVersion: { increment: 1 },
          transactionPinHash: null, transactionPinVersion: { increment: 1 },
        },
      });
      if (result.count !== 1) return false;
      const now = new Date();
      await tx.staffPinResetToken.updateMany({ where: { userId, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
      await tx.accountPasswordResetToken.updateMany({ where: { userId, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
      await tx.auditLog.create({ data: { propertyId: actor.propertyId, userId: actor.id, module: "Staff Administration", action: "REVOKE_STAFF_ACCESS", status: "Success", entityType: "User", entityId: userId, description: "Employee access revoked. Historical activity was retained." } });
      return true;
    });
    return revoked ? NextResponse.json({ message: "Employee access revoked." }, { headers }) : NextResponse.json({ error: "No active employee was found." }, { status: 404, headers });
  } catch (error) {
    return NextResponse.json({ error: "Employee access could not be revoked." }, { status: authorizationStatus(error) ?? 400, headers });
  }
}

export async function PATCH(request: Request) {
  try {
    const actor = await requireManagerOperationalAccess();
    const parsed = employeeTarget.safeParse(await readPasswordRequest(request));
    if (!parsed.success) return NextResponse.json({ error: "Choose an employee." }, { status: 400, headers });
    if (!staffPinEmailIsConfigured()) return NextResponse.json({ error: "Email delivery is not configured for this portal." }, { status: 503, headers });
    const user = await prisma.user.findFirst({ where: { ...employeeScope(parsed.data.userId, actor.propertyId), transactionPinHash: null }, select: { id: true, name: true, email: true } });
    if (!user) return NextResponse.json({ error: "No active employee awaiting PIN setup was found." }, { status: 404, headers });
    const attempts = await prisma.staffPinResetToken.count({ where: { userId: user.id, requestedAt: { gte: new Date(Date.now() - 60_000) } } });
    if (attempts) return NextResponse.json({ error: "A setup email was attempted recently. Wait one minute before trying again." }, { status: 429, headers });
    await deliverStaffPinLink({ propertyId: actor.propertyId, user, requestedByPosId: actor.id, mode: "set" });
    return NextResponse.json({ message: "Private PIN setup link sent to the employee’s registered email." }, { headers });
  } catch (error) {
    return NextResponse.json({ error: "The PIN setup email could not be sent. Please try again or check the mail settings." }, { status: authorizationStatus(error) ?? 503, headers });
  }
}
