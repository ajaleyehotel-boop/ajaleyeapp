import { randomUUID } from "node:crypto";
import { z } from "zod";
import { authorizationStatus } from "@/lib/authorization";
import { carWashAccess } from "@/lib/car-wash-access";
import { passwordResponseHeaders as headers, readPasswordRequest } from "@/lib/password-request";
import { prisma } from "@/lib/prisma";
import { fourDigitPin, hashStaffTransactionPin } from "@/lib/staff-pin";
import { restrictedStationPermissions } from "@/lib/staff-service-rules";
import { staffIdCandidatesFromName } from "@/lib/staff-administration-policy";

const portalSchema = z.enum(["owner", "manager"]);
const resetSchema = z.object({
  staffId: z.string().trim().toUpperCase().min(1).max(80),
  pin: z.string().regex(fourDigitPin),
  confirmPin: z.string().regex(fourDigitPin),
}).strict();
const employeeSelect = { id: true, name: true, staffId: true } as const;
const employeeScope = (propertyId: string) => ({
  propertyId, active: true, role: "STAFF" as const, staffId: { not: null },
  NOT: { permissions: { hasSome: restrictedStationPermissions } },
});
const respond = (body: object, status = 200) => Response.json(body, { status, headers });

export async function GET(request: Request) {
  const portal = portalSchema.safeParse(new URL(request.url).searchParams.get("portal"));
  if (!portal.success) return respond({ error: "Open the Owner or Manager portal." }, 400);
  try {
    const { propertyId } = await carWashAccess(portal.data);
    const staff = await prisma.user.findMany({ where: employeeScope(propertyId), select: employeeSelect, orderBy: [{ name: "asc" }, { staffId: "asc" }] });
    return respond({ staff });
  } catch (error) {
    return respond({ error: "Could not load the staff list." }, authorizationStatus(error) ?? 503);
  }
}

export async function PUT(request: Request) {
  const portal = portalSchema.safeParse(new URL(request.url).searchParams.get("portal"));
  if (!portal.success) return respond({ error: "Open the Owner or Manager portal." }, 400);
  try {
    const { propertyId, managerId } = await carWashAccess(portal.data);
    const input = z.object({ name: z.string().trim().min(2).max(120) }).strict().safeParse(await readPasswordRequest(request).catch(() => null));
    if (!input.success) return respond({ error: "Enter the employee’s full name." }, 400);
    const candidates = staffIdCandidatesFromName(input.data.name);
    if (!candidates.length) return respond({ error: "Enter a name that can generate a Staff ID." }, 400);
    const employee = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ajaleye:staff-registration'))`;
      const existing = await tx.user.findMany({ where: { staffId: { in: candidates } }, select: { staffId: true } });
      const used = new Set(existing.map(user => user.staffId));
      const staffId = candidates.find(candidate => !used.has(candidate));
      if (!staffId) return null;
      const staff = await tx.user.create({ data: {
        propertyId, staffId, name: input.data.name, role: "STAFF",
        email: `car-wash-${randomUUID()}@staff.ajaleye.invalid`,
        permissions: ["car-wash.manage"],
      }, select: employeeSelect });
      await tx.auditLog.create({ data: {
        propertyId, userId: managerId, module: "Staff Administration", action: "REGISTER_STAFF",
        status: "Success", entityType: "User", entityId: staff.id, description: `Registered Car Wash staff account ${staffId}`,
      } });
      return staff;
    });
    if (!employee) return respond({ error: "A unique Staff ID could not be generated. Enter the employee’s fuller name." }, 409);
    return respond({ employee }, 201);
  } catch (error) {
    return respond({ error: "Could not register the employee." }, authorizationStatus(error) ?? 503);
  }
}

export async function DELETE(request: Request) {
  const portal = portalSchema.safeParse(new URL(request.url).searchParams.get("portal"));
  if (!portal.success) return respond({ error: "Open the Owner or Manager portal." }, 400);
  try {
    const { propertyId, managerId } = await carWashAccess(portal.data);
    const input = z.object({ userId: z.string().min(1).max(120) }).strict().safeParse(await readPasswordRequest(request).catch(() => null));
    if (!input.success) return respond({ error: "Choose a staff member to remove." }, 400);
    const { userId } = input.data;
    const removed = await prisma.$transaction(async tx => {
      const updated = await tx.user.updateMany({
        where: { ...employeeScope(propertyId), id: userId },
        data: {
          active: false, passwordHash: null, passwordChangeRequired: true, passwordVersion: { increment: 1 },
          transactionPinHash: null, transactionPinVersion: { increment: 1 },
        },
      });
      if (updated.count !== 1) return false;
      const now = new Date();
      await tx.staffPinResetToken.updateMany({ where: { userId, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
      await tx.accountPasswordResetToken.updateMany({ where: { userId, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
      await tx.auditLog.create({ data: {
        propertyId, userId: managerId, module: "Staff Administration", action: "REVOKE_STAFF_ACCESS",
        status: "Success", entityType: "User", entityId: userId, description: "Staff access removed from Car Wash Management.",
      } });
      return true;
    }, { isolationLevel: "Serializable" });
    return removed ? respond({ message: "Staff access removed." }) : respond({ error: "No active employee was found." }, 404);
  } catch (error) {
    return respond({ error: "Could not remove staff access." }, authorizationStatus(error) ?? 503);
  }
}

export async function POST(request: Request) {
  const portal = portalSchema.safeParse(new URL(request.url).searchParams.get("portal"));
  if (!portal.success) return respond({ error: "Open the Owner or Manager portal." }, 400);

  try {
    const { propertyId, managerId } = await carWashAccess(portal.data);
    if (!managerId) return respond({ error: "Owner or manager access is required." }, 403);
    const input = resetSchema.safeParse(await readPasswordRequest(request).catch(() => null));
    if (!input.success || input.data.pin !== input.data.confirmPin) {
      return respond({ error: "Enter the Staff ID and the same four-digit PIN twice." }, 400);
    }
    const { staffId, pin } = input.data;
    const scope = { ...employeeScope(propertyId), staffId };
    const employee = await prisma.user.findFirst({
      where: scope, select: { id: true, name: true, transactionPinVersion: true },
    });
    if (!employee) return respond({ error: "No active staff member eligible for Car Wash was found with that Staff ID." }, 404);

    const pinHash = await hashStaffTransactionPin(employee.id, pin);
    const saved = await prisma.$transaction(async tx => {
      const now = new Date();
      const updated = await tx.user.updateMany({
        where: { ...scope, id: employee.id, transactionPinVersion: employee.transactionPinVersion },
        data: {
          transactionPinHash: pinHash, transactionPinVersion: { increment: 1 },
          pinUpdatedAt: now, pinFailedAttempts: 0, pinLockedUntil: null,
        },
      });
      if (updated.count !== 1) return false;
      await tx.staffPinResetToken.updateMany({
        where: { userId: employee.id, usedAt: null, revokedAt: null }, data: { revokedAt: now },
      });
      await tx.auditLog.create({ data: {
        propertyId, userId: managerId, module: "Staff PIN", action: "RESET_STAFF_PIN",
        status: "Success", entityType: "User", entityId: employee.id,
        description: "Staff action PIN reset from Car Wash Management.",
      } });
      return true;
    }, { isolationLevel: "Serializable" });
    if (!saved) return respond({ error: "The staff record changed. Check the Staff ID and try again." }, 409);
    return respond({ message: `Staff PIN saved for ${employee.name} (${staffId}).` });
  } catch (error) {
    return respond({ error: "The staff PIN could not be saved. Check your access and try again." }, authorizationStatus(error) ?? 503);
  }
}
