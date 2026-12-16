import "server-only";
import { cache } from "react";
import { auth, managementPortal, type Portal } from "../../auth";
import { prisma } from "@/lib/prisma";

export type AccountRole = "OWNER" | "MANAGER" | "STAFF";
export type AuthorizedAccount = {
  id: string;
  role: AccountRole;
  propertyId: string;
  active: true;
  permissions: string[];
  staffId: string | null;
  name: string;
};

export class AuthorizationError extends Error {
  constructor(public readonly code: "UNAUTHENTICATED" | "FORBIDDEN") {
    super(code);
    this.name = "AuthorizationError";
  }
}

const POS_IDS = new Set(["RCP-01", "IBR-01", "LNG-01"]);

/** Resolve identity and property exclusively from the current server session. */
export const requireActiveAccount = cache(async (portal: Portal = "owner"): Promise<AuthorizedAccount> => {
  const session = await auth(portal);
  if ((session as { accountCheckUnavailable?: boolean } | null)?.accountCheckUnavailable) {
    throw new Error("ACCOUNT_CHECK_UNAVAILABLE");
  }
  const sessionId = (session?.user as { id?: string } | undefined)?.id;
  if (!sessionId) throw new AuthorizationError("UNAUTHENTICATED");
  const user = sessionId === "local-owner"
    ? await prisma.user.findFirst({
        where: { role: "OWNER", active: true },
        orderBy: { createdAt: "asc" },
        select: { id: true, role: true, propertyId: true, active: true, permissions: true, staffId: true, name: true },
      })
    : await prisma.user.findUnique({
        where: { id: sessionId },
        select: { id: true, role: true, propertyId: true, active: true, permissions: true, staffId: true, name: true },
      });
  if (!user?.active) throw new AuthorizationError("FORBIDDEN");
  return { ...user, active: true };
});

export function isPosCentreAccount(account: Pick<AuthorizedAccount, "staffId" | "permissions">) {
  return account.permissions.includes("pos.login") && POS_IDS.has(account.staffId ?? "");
}

export async function requireOwnerFinancialAccess() {
  const account = await requireActiveAccount();
  if (account.role !== "OWNER") throw new AuthorizationError("FORBIDDEN");
  return account;
}

export async function requireManagerOperationalAccess(portal?: "owner" | "manager") {
  const account = await requireActiveAccount(portal ?? await managementPortal());
  if (account.role !== "OWNER" && account.role !== "MANAGER") throw new AuthorizationError("FORBIDDEN");
  return account;
}

export async function requireCashHandoverManager() {
  const account = await requireActiveAccount("manager");
  if (
    account.role !== "MANAGER" ||
    isPosCentreAccount(account)
  ) throw new AuthorizationError("FORBIDDEN");
  return account;
}

export async function requirePermission(permission: string) {
  const account = await requireActiveAccount(await managementPortal());
  if (account.role !== "OWNER" && !account.permissions.includes("*") && !account.permissions.includes(permission)) {
    throw new AuthorizationError("FORBIDDEN");
  }
  return account;
}

export function assertPropertyOwnership(propertyId: string, account: Pick<AuthorizedAccount, "propertyId">) {
  if (propertyId !== account.propertyId) throw new AuthorizationError("FORBIDDEN");
}

export function authorizationStatus(error: unknown) {
  if (error instanceof AuthorizationError) return error.code === "UNAUTHENTICATED" ? 401 : 403;
  if (error instanceof Error && error.message === "UNAUTHENTICATED") return 401;
  if (error instanceof Error && error.message === "FORBIDDEN") return 403;
  return null;
}
