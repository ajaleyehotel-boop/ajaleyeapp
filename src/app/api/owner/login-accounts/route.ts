import { randomInt } from "node:crypto";
import { hash } from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { authorizationStatus, requireManagerOperationalAccess, requireOwnerFinancialAccess } from "@/lib/authorization";
import { staffIdCandidatesFromName } from "@/lib/staff-administration-policy";
import { passwordResponseHeaders as headers, readPasswordRequest } from "@/lib/password-request";
import { stationLoginEmail } from "@/lib/station-login";
import { deletedAccountDomain } from "@/lib/deleted-account";

const stations = [
  { id: "CWS-01", name: "Car Wash Station", outlet: "HOTEL" as const, permission: "car-wash.station", portal: "staff" },
  { id: "RCP-01", name: "Reception POS", outlet: "HOTEL" as const, permission: "pos.login", portal: "staff" },
  { id: "IBR-01", name: "Bar Services POS", outlet: "BAR" as const, permission: "pos.login", portal: "staff" },
  { id: "LNG-01", name: "Bar Services POS", outlet: "LOUNGE" as const, permission: "pos.login", portal: "staff" },
  { id: "KIT-01", name: "Kitchen Station", outlet: "RESTAURANT" as const, permission: "kitchen.station", portal: "kitchen" },
];
const stationId = z.enum(["RCP-01", "IBR-01", "LNG-01", "KIT-01", "CWS-01"]);
const schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("manager"), name: z.string().trim().min(2).max(120), email: z.string().trim().email().max(180) }),
  z.object({ kind: z.literal("station"), stationId, username: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,39}$/), pin: z.string().regex(/^[0-9]{4}$/), recoveryEmail: z.union([z.literal(""), z.string().trim().email().max(180)]).optional() }),
  z.object({ kind: z.literal("manager-reset"), userId: z.string().min(1).max(80) }),
]);
const select = { id: true, name: true, email: true, staffId: true, role: true, active: true, passwordChangeRequired: true, accountRecoveryEmail: true } as const;

export async function GET(request: Request) {
  try {
    const carWash = new URL(request.url).searchParams.get("scope") === "car-wash";
    const actor = carWash ? await requireManagerOperationalAccess() : await requireOwnerFinancialAccess();
    const accounts = await prisma.user.findMany({ where: { propertyId: actor.propertyId, email: { not: { endsWith: deletedAccountDomain } }, ...(carWash ? { staffId: "CWS-01", role: "STAFF" as const } : { OR: [{ role: "MANAGER" as const }, { staffId: { in: stations.map(s => s.id) } }] }) }, select, orderBy: { name: "asc" } });
    return NextResponse.json({ accounts, stations: carWash ? stations.filter(station => station.id === "CWS-01") : stations }, { headers });
  } catch (error) { return NextResponse.json({ error: "Owner access is required." }, { status: authorizationStatus(error) ?? 500, headers }); }
}

export async function DELETE(request: Request) {
  try {
    const carWash = new URL(request.url).searchParams.get("scope") === "car-wash";
    const actor = carWash ? await requireManagerOperationalAccess() : await requireOwnerFinancialAccess();
    const parsed = z.union([
      z.object({ directoryUserId: z.string().min(1).max(120) }).strict(),
      z.object({ userId: z.string().min(1).max(80) }).strict(),
      z.object({ stationId }).strict(),
    ]).safeParse(await readPasswordRequest(request));
    if (!parsed.success) return NextResponse.json({ error: "Choose the login to remove." }, { status: 400, headers });
    const target = parsed.data;
    if (carWash && !("stationId" in target && target.stationId === "CWS-01")) return NextResponse.json({ error: "Select the Car Wash Station." }, { status: 403, headers });
    if ("directoryUserId" in target) return await deleteDirectoryAccount(actor, target.directoryUserId);
    const station = "stationId" in target ? stations.find(item => item.id === target.stationId)! : null;
    const removed = await prisma.$transaction(async tx => {
      if (station) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ajaleye:staff-registration'))`;
      const stationAccount = station ? await tx.user.findFirst({ where: { propertyId: actor.propertyId, staffId: station.id, role: "STAFF", permissions: { has: station.permission }, active: true }, select: { id: true } }) : null;
      const userId = "userId" in target ? target.userId : stationAccount?.id;
      if (!userId) return false;
      const updated = await tx.user.updateMany({ where: { id: userId, propertyId: actor.propertyId, role: station ? "STAFF" : "MANAGER", active: true }, data: { active: false, passwordHash: null, passwordVersion: { increment: 1 }, passwordChangeRequired: true, accountRecoveryEmail: null, ...(station ? { email: `${station.id.toLowerCase()}@station.ajaleye.invalid` } : {}) } });
      if (updated.count !== 1) return false;
      await tx.accountPasswordResetToken.updateMany({ where: { userId, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.auditLog.create({ data: { propertyId: actor.propertyId, userId: actor.id, module: "Account Administration", action: station ? "REMOVE_STATION_LOGIN" : "REMOVE_MANAGER_LOGIN", status: "Success", entityType: "User", entityId: userId, description: "Owner removed login access and revoked existing sessions and password reset links." } });
      return true;
    });
    return removed ? NextResponse.json({ message: "Login removed. Existing sessions and reset links are revoked." }, { headers }) : NextResponse.json({ error: "An active login was not found." }, { status: 404, headers });
  } catch (error) { return NextResponse.json({ error: "Login access could not be removed." }, { status: authorizationStatus(error) ?? 400, headers }); }
}

async function deleteDirectoryAccount(actor: Awaited<ReturnType<typeof requireOwnerFinancialAccess>>, userId: string) {
  const result = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ajaleye:staff-registration'))`;
    const where = {
      id: userId, propertyId: actor.propertyId,
      email: { not: { endsWith: deletedAccountDomain } },
      OR: [{ staffId: null }, { staffId: { notIn: stations.map(station => station.id) } }],
      NOT: { permissions: { hasSome: stations.map(station => station.permission) } },
    };
    const account = await tx.user.findFirst({ where, select: { role: true, active: true } });
    if (!account) return "missing";
    if (account.role === "OWNER" && account.active) {
      const replacement = await tx.user.findFirst({
        where: { propertyId: actor.propertyId, id: { not: userId }, role: "OWNER", active: true, passwordHash: { not: null }, passwordChangeRequired: false },
        select: { id: true },
      });
      if (!replacement) return "last-owner";
    }
    const updated = await tx.user.updateMany({ where, data: {
      email: `${userId}${deletedAccountDomain}`, staffId: null, ownerId: null, active: false,
      passwordHash: null, quickPinHash: null, transactionPinHash: null, accountRecoveryEmail: null,
      passwordVersion: { increment: 1 }, transactionPinVersion: { increment: 1 }, passwordChangeRequired: true,
    } });
    if (updated.count !== 1) return "missing";
    const now = new Date();
    const openTokens = { userId, usedAt: null, revokedAt: null };
    await tx.staffPinResetToken.updateMany({ where: openTokens, data: { revokedAt: now } });
    await tx.accountPasswordResetToken.updateMany({ where: openTokens, data: { revokedAt: now } });
    await tx.auditLog.create({ data: {
      propertyId: actor.propertyId, userId: actor.id, module: "Account Administration", action: "DELETE_DIRECTORY_ACCOUNT",
      status: "Success", entityType: "User", entityId: userId, description: "Account removed from the directory. Historical attribution was retained.",
    } });
    return "deleted";
  });
  if (result === "last-owner") return NextResponse.json({ error: "Keep at least one other active Owner with a working password before deleting this Owner ID." }, { status: 409, headers });
  if (result === "missing") return NextResponse.json({ error: "This account is unavailable. Shared station logins are deleted under Manager & Station Logins." }, { status: 404, headers });
  return NextResponse.json({ message: "Account deleted from the directory." }, { headers });
}

export async function POST(request: Request) {
  try {
    const carWash = new URL(request.url).searchParams.get("scope") === "car-wash";
    const actor = carWash ? await requireManagerOperationalAccess() : await requireOwnerFinancialAccess();
    const parsed = schema.safeParse(await readPasswordRequest(request));
    if (!parsed.success) return NextResponse.json({ error: "Check the manager details, or enter a station username of 3–40 letters, digits, dots, hyphens or underscores and a four-digit PIN." }, { status: 400, headers });
    const body = parsed.data;
    if (carWash && !(body.kind === "station" && body.stationId === "CWS-01")) return NextResponse.json({ error: "Select the Car Wash Station." }, { status: 403, headers });
    const temporaryPassword = body.kind === "station" ? null : String(randomInt(1_000_000)).padStart(6, "0");
    const passwordHash = await hash(body.kind === "station" ? body.pin : temporaryPassword!, 12);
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
        if (existing && !existing.active && body.kind !== "station") throw new Error("NOT_FOUND");
        const stationEmail = body.kind === "station" ? stationLoginEmail(body.username) : null;
        if (stationEmail) {
          const claimed = await tx.user.findUnique({ where: { email: stationEmail }, select: { id: true } });
          const fixedId = stations.find(item => item.id.toLowerCase() === (body.kind === "station" ? body.username : ""));
          if ((claimed && claimed.id !== existing?.id) || (fixedId && fixedId.id !== station?.id)) throw new Error("USERNAME_EXISTS");
        }
        if (existing) user = await tx.user.update({ where: { id: existing.id }, data: { passwordHash, passwordChangeRequired: body.kind !== "station", passwordVersion: { increment: 1 }, failedLogins: 0, lockedUntil: null, ...(body.kind === "station" ? { active: true, email: stationEmail!, accountRecoveryEmail: body.recoveryEmail?.toLowerCase() || null } : {}) }, select });
        else {
          const outlet = await tx.outlet.findFirst({ where: { propertyId: actor.propertyId, type: station!.outlet }, select: { id: true } });
          if (!outlet || body.kind !== "station") throw new Error("NOT_FOUND");
          user = await tx.user.create({ data: { propertyId: actor.propertyId, staffId: station!.id, name: station!.name, email: stationEmail!, accountRecoveryEmail: body.recoveryEmail?.toLowerCase() || null, passwordHash, passwordChangeRequired: false, passwordVersion: 1, role: "STAFF", permissions: [station!.permission], outlets: { create: { outletId: outlet.id } } }, select });
        }
      }
      await tx.accountPasswordResetToken.updateMany({ where: { userId: user.id, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.auditLog.create({ data: { propertyId: actor.propertyId, userId: actor.id, module: "Account Administration", action: body.kind === "station" ? "REGISTER_STATION_LOGIN" : "ISSUE_INITIAL_PASSWORD", status: "Success", entityType: "User", entityId: user.id, description: body.kind === "station" ? "Owner saved a station login and revoked previous sessions." : "Owner issued a temporary login password. A password change is required before portal access." } });
      return user;
    });
    if (body.kind === "station") return NextResponse.json({ account, message: "Station login saved. The username and PIN can be used immediately." }, { status: 201, headers });
    return NextResponse.json({ account, temporaryPassword, identifier: account.email, portal: "manager", message: "Save these details privately now. The temporary password is shown only in this response and must be changed before sign-in." }, { status: 201, headers });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    const status = authorizationStatus(error) ?? (["EMAIL_EXISTS", "USERNAME_EXISTS", "P2002"].includes(code) ? 409 : ["NAME_INVALID", "NOT_FOUND", "BAD_REQUEST"].includes(code) ? 400 : 500);
    if (status >= 500) console.error("ACCOUNT_ISSUE_FAILED", error instanceof Prisma.PrismaClientKnownRequestError ? error.code : "REQUEST_FAILED");
    return NextResponse.json({ error: code === "EMAIL_EXISTS" ? "This email is already registered. Use the existing manager's reissue button when appropriate." : code === "USERNAME_EXISTS" || code === "P2002" ? "That station username or account is already in use." : code === "NAME_INVALID" ? "Enter the manager's fuller name to generate a unique Staff ID." : status === 403 || status === 401 ? "Owner access is required." : "Login details could not be issued. Check the details and try again." }, { status, headers });
  }
}
