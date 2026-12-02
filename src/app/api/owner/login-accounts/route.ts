import { randomBytes } from "node:crypto";
import { hash } from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { authorizationStatus, requireOwnerFinancialAccess } from "@/lib/authorization";
import { staffIdCandidatesFromName } from "@/lib/staff-administration-policy";
import { passwordResponseHeaders as headers, readPasswordRequest } from "@/lib/password-request";

const stations = [
  { id: "RCP-01", name: "Reception POS", outlet: "HOTEL" as const, permission: "pos.login", portal: "staff" },
  { id: "IBR-01", name: "Indoor Bar POS", outlet: "BAR" as const, permission: "pos.login", portal: "staff" },
  { id: "LNG-01", name: "Lounge POS", outlet: "LOUNGE" as const, permission: "pos.login", portal: "staff" },
  { id: "KIT-01", name: "Kitchen Station", outlet: "RESTAURANT" as const, permission: "kitchen.station", portal: "kitchen" },
];
const schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("manager"), name: z.string().trim().min(2).max(120), email: z.string().trim().email().max(180) }),
  z.object({ kind: z.literal("station"), stationId: z.enum(["RCP-01", "IBR-01", "LNG-01", "KIT-01"]), recoveryEmail: z.string().trim().email().max(180) }),
  z.object({ kind: z.literal("manager-reset"), userId: z.string().min(1).max(80) }),
]);
const select = { id: true, name: true, email: true, staffId: true, role: true, active: true, passwordChangeRequired: true, accountRecoveryEmail: true } as const;

export async function GET() {
  try {
    const actor = await requireOwnerFinancialAccess();
    const accounts = await prisma.user.findMany({ where: { propertyId: actor.propertyId, OR: [{ role: "MANAGER" }, { staffId: { in: stations.map(s => s.id) } }] }, select, orderBy: { name: "asc" } });
    return NextResponse.json({ accounts, stations }, { headers });
  } catch (error) { return NextResponse.json({ error: "Owner access is required." }, { status: authorizationStatus(error) ?? 500, headers }); }
}

export async function DELETE(request: Request) {
  try {
    const actor = await requireOwnerFinancialAccess();
    const parsed = z.object({ userId: z.string().min(1).max(80) }).safeParse(await readPasswordRequest(request));
    if (!parsed.success) return NextResponse.json({ error: "Choose the manager login to remove." }, { status: 400, headers });
    const removed = await prisma.$transaction(async tx => {
      const updated = await tx.user.updateMany({ where: { id: parsed.data.userId, propertyId: actor.propertyId, role: "MANAGER", active: true }, data: { active: false, passwordHash: null, passwordVersion: { increment: 1 }, passwordChangeRequired: true, accountRecoveryEmail: null } });
      if (updated.count !== 1) return false;
      await tx.accountPasswordResetToken.updateMany({ where: { userId: parsed.data.userId, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.auditLog.create({ data: { propertyId: actor.propertyId, userId: actor.id, module: "Account Administration", action: "REMOVE_MANAGER_LOGIN", status: "Success", entityType: "User", entityId: parsed.data.userId, description: "Owner removed manager login access and revoked existing sessions and password reset links." } });
      return true;
    });
    return removed ? NextResponse.json({ message: "Manager login removed. Their email can no longer sign in or recover this account. Existing sessions are revoked." }, { headers }) : NextResponse.json({ error: "An active manager login was not found." }, { status: 404, headers });
  } catch (error) { return NextResponse.json({ error: "Manager access could not be removed." }, { status: authorizationStatus(error) ?? 400, headers }); }
}

export async function POST(request: Request) {
  try {
    const actor = await requireOwnerFinancialAccess();
    const parsed = schema.safeParse(await readPasswordRequest(request));
    if (!parsed.success) return NextResponse.json({ error: "Enter a valid manager name/email or station recovery email." }, { status: 400, headers });
    const body = parsed.data;
    const temporaryPassword = `Aj!${randomBytes(18).toString("base64url")}9aA`;
    const passwordHash = await hash(temporaryPassword, 12);
    const account = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ajaleye:staff-registration'))`;
      let user;
      if (body.kind === "manager") {
        const email = body.email.toLowerCase();
        if (await tx.user.findUnique({ where: { email }, select: { id: true } })) throw new Error("EMAIL_EXISTS");
        const candidates = staffIdCandidatesFromName(body.name);
        const existing = await tx.user.findMany({ where: { staffId: { in: candidates } }, select: { staffId: true } });
        const staffId = candidates.find(value => !existing.some(u => u.staffId === value));
        if (!staffId) throw new Error("NAME_INVALID");
        const outlets = await tx.outlet.findMany({ where: { propertyId: actor.propertyId }, select: { id: true } });
        user = await tx.user.create({ data: { propertyId: actor.propertyId, name: body.name, email, staffId, role: "MANAGER", passwordHash, passwordChangeRequired: true, passwordVersion: 1, permissions: ["operations:read", "tasks:assign", "tasks:priority", "tasks:due", "tasks:reassign", "tasks:review", "tasks:request-explanation", "hall.booking.manage", "notifications:read"], outlets: { create: outlets.map(o => ({ outletId: o.id })) } }, select });
      } else {
        const station = body.kind === "station" ? stations.find(s => s.id === body.stationId)! : null;
        const existing = await tx.user.findFirst({ where: { propertyId: actor.propertyId, ...(body.kind === "station" ? { role: "STAFF", staffId: body.stationId, permissions: { has: station!.permission } } : { id: body.userId, role: "MANAGER" }) }, select });
        if (!existing && !station) throw new Error("NOT_FOUND");
        if (existing && !existing.active) throw new Error("NOT_FOUND");
        if (existing) user = await tx.user.update({ where: { id: existing.id }, data: { passwordHash, passwordChangeRequired: true, passwordVersion: { increment: 1 }, failedLogins: 0, lockedUntil: null, ...(body.kind === "station" ? { accountRecoveryEmail: body.recoveryEmail.toLowerCase() } : {}) }, select });
        else {
          const outlet = await tx.outlet.findFirst({ where: { propertyId: actor.propertyId, type: station!.outlet }, select: { id: true } });
          if (!outlet || body.kind !== "station") throw new Error("NOT_FOUND");
          user = await tx.user.create({ data: { propertyId: actor.propertyId, staffId: station!.id, name: station!.name, email: `${station!.id.toLowerCase()}@station.ajaleye.invalid`, accountRecoveryEmail: body.recoveryEmail.toLowerCase(), passwordHash, passwordChangeRequired: true, passwordVersion: 1, role: "STAFF", permissions: [station!.permission], outlets: { create: { outletId: outlet.id } } }, select });
        }
      }
      await tx.accountPasswordResetToken.updateMany({ where: { userId: user.id, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.auditLog.create({ data: { propertyId: actor.propertyId, userId: actor.id, module: "Account Administration", action: "ISSUE_INITIAL_PASSWORD", status: "Success", entityType: "User", entityId: user.id, description: "Owner issued a temporary login password. A password change is required before portal access." } });
      return user;
    });
    return NextResponse.json({ account, temporaryPassword, identifier: body.kind === "station" ? account.staffId : account.email, portal: account.staffId === "KIT-01" ? "kitchen" : account.role === "MANAGER" ? "manager" : "staff", message: "Save these details privately now. The temporary password is shown only in this response and must be changed before sign-in." }, { status: 201, headers });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    const status = authorizationStatus(error) ?? (code === "EMAIL_EXISTS" ? 409 : ["NAME_INVALID", "NOT_FOUND", "BAD_REQUEST"].includes(code) ? 400 : 500);
    if (status >= 500) console.error("ACCOUNT_ISSUE_FAILED", error instanceof Prisma.PrismaClientKnownRequestError ? error.code : "REQUEST_FAILED");
    return NextResponse.json({ error: code === "EMAIL_EXISTS" ? "This email is already registered. Use the existing manager's reissue button when appropriate." : code === "NAME_INVALID" ? "Enter the manager's fuller name to generate a unique Staff ID." : status === 403 || status === 401 ? "Owner access is required." : "Login details could not be issued. Check the details and try again." }, { status, headers });
  }
}
