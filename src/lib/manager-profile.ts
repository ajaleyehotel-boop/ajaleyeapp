import { serviceLocationLabel } from "@/lib/service-location-label";
import "server-only";

import { prisma } from "@/lib/prisma";
import { safeOperationalSummary } from "@/lib/manager-safe-data";

export type ManagerProfileData = {
  connected: boolean;
  asOf: number;
  user: {
    id: string;
    name: string;
    email: string;
    staffId: string;
    role: string;
    active: boolean;
    lastLogin: string | null;
    permissions: string[];
    outlets: string[];
  };
  activity: {
    id: string;
    action: string;
    module: string;
    text: string;
    at: string;
    status: string;
  }[];
};

const empty: ManagerProfileData = {
  connected: false,
  asOf: 0,
  user: {
    id: "",
    name: "Manager",
    email: "",
    staffId: "—",
    role: "Manager",
    active: false,
    lastLogin: null,
    permissions: [],
    outlets: [],
  },
  activity: [],
};

const managerSelect = {
  id: true,
  name: true,
  email: true,
  staffId: true,
  role: true,
  active: true,
  lastLoginAt: true,
  permissions: true,
  outlets: { select: { outlet: { select: { name: true } } } },
} as const;

export async function getManagerProfile(userId: string): Promise<ManagerProfileData> {
  try {
    const user = userId === "local-owner"
      ? (await prisma.user.findFirst({
          where: { role: "MANAGER", active: true },
          select: managerSelect,
          orderBy: { createdAt: "asc" },
        })) ?? await prisma.user.findFirst({
          where: { role: "OWNER", active: true },
          select: managerSelect,
          orderBy: { createdAt: "asc" },
        })
      : await prisma.user.findFirst({
          where: { id: userId, role: { in: ["OWNER", "MANAGER"] }, active: true },
          select: managerSelect,
        });

    if (!user) return empty;

    const activity = await prisma.auditLog.findMany({
      where: { userId: user.id },
      select: {
        id: true,
        action: true,
        module: true,
        entityType: true,
        entityId: true,
        createdAt: true,
        status: true,
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    });

    return {
      connected: true,
      asOf: Date.now(),
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        staffId: user.staffId ?? (user.role === "OWNER" ? "OWNER" : "—"),
        role: user.role,
        active: user.active,
        lastLogin: user.lastLoginAt?.toISOString() ?? null,
        permissions: user.permissions,
        outlets: [...new Set(user.outlets.map(({ outlet }) => serviceLocationLabel(outlet.name)))],
      },
      activity: activity.map((item) => ({
        id: item.id,
        action: item.action,
        module: item.module,
        text: safeOperationalSummary(item),
        at: item.createdAt.toISOString(),
        status: item.status,
      })),
    };
  } catch {
    return empty;
  }
}
