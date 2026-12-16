import type { Prisma } from "@prisma/client";
import { deletedAccountDomain } from "@/lib/deleted-account";
import "server-only";

import { netOrderMinor } from "@/lib/accounting";
import { requireOwnerFinancialAccess } from "@/lib/authorization";
import { businessRangeBounds, type BusinessRange } from "@/lib/date-range";
import { prisma } from "@/lib/prisma";

type StaffRow = {
  id: string;
  staffId: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
  outlets: string[];
  permissions: string[];
  pinConfigured: boolean;
  salesMinor: number;
  orders: number;
};

const empty = {
  connected: false,
  total: 0,
  active: 0,
  inactive: 0,
  activeStaff: 0,
  assignedStaff: 0,
  unassignedStaff: 0,
  pinReady: 0,
  pinPending: 0,
  departments: [] as { name: string; count: number; percentage: number }[],
  staff: [] as StaffRow[],
  recent: [] as { id: string; name: string; action: string; at: string }[],
  roleOptions: [] as string[],
  outletOptions: [] as { id: string; name: string }[],
};

export async function getStaffOverview(filters: { q?: string; role?: string; status?: string; outlet?: string } = {}, range: BusinessRange = "month", from?: Date, to?: Date) {
  try {
    const { propertyId } = await requireOwnerFinancialAccess();
    const period = businessRangeBounds(range, from, to);
    const staffWhere: Prisma.UserWhereInput = {
          propertyId,
          email: { not: { endsWith: deletedAccountDomain } },
          NOT: { role: "STAFF", permissions: { hasSome: ["pos.login", "kitchen.station", "car-wash.station"] } },
          ...(filters.q ? {
            OR: [
              { name: { contains: filters.q, mode: "insensitive" } },
              { email: { contains: filters.q, mode: "insensitive" } },
              { staffId: { contains: filters.q, mode: "insensitive" } },
            ],
          } : {}),
          ...(filters.role && ["OWNER", "MANAGER", "STAFF"].includes(filters.role)
            ? { role: filters.role as "OWNER" | "MANAGER" | "STAFF" }
            : {}),
          ...(filters.status === "active" ? { active: true } : filters.status === "inactive" ? { active: false } : {}),
          ...(filters.outlet ? { outlets: { some: { outletId: filters.outlet } } } : {}),
        };
    const hasStaffFilters=Boolean(filters.q||filters.role||filters.status||filters.outlet);
    const [users, outlets, audit] = await Promise.all([
      prisma.user.findMany({
        where: staffWhere,
        include: {
          outlets: { include: { outlet: { select: { id: true, name: true } } } },
          orders: {
            where: { status: "COMPLETED", completedAt: { gte: period.start, lt: period.end } },
            select: { totalMinor: true, refunds: { select: { amountMinor: true } } },
          },
        },
        orderBy: [{ active: "desc" }, { name: "asc" }],
        take: 250,
      }),
      prisma.outlet.findMany({
        where: { propertyId },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
      prisma.auditLog.findMany({
        where: { propertyId, ...(hasStaffFilters?{user:staffWhere}:{}), createdAt: { gte: period.start, lt: period.end }, module: { in: ["STAFF", "AUTH", "ORDER", "SERVICE"] } },
        include: { user: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        take: 8,
      }),
    ]);

    const staff: StaffRow[] = users.map((user) => ({
      id: user.id,
      staffId: user.staffId ?? user.ownerId ?? "Not assigned",
      name: user.name,
      email: user.email,
      role: user.role,
      active: user.active,
      outlets: user.outlets.map((item) => item.outlet.name),
      permissions: user.permissions,
      pinConfigured: user.role === "STAFF" && Boolean(user.transactionPinHash),
      salesMinor: user.orders.reduce((sum, order) => sum + Number(netOrderMinor(order)), 0),
      orders: user.orders.length,
    }));

    const operationalStaff = staff.filter((user) => user.role === "STAFF");
    const activeStaff = operationalStaff.filter((user) => user.active);
    const departmentMap = new Map<string, number>();
    for (const user of operationalStaff) {
      for (const assignment of user.outlets) {
        departmentMap.set(assignment, (departmentMap.get(assignment) ?? 0) + 1);
      }
    }
    const assignmentTotal = [...departmentMap.values()].reduce((sum, count) => sum + count, 0);
    const pinReady = activeStaff.filter((user) => user.pinConfigured).length;

    return {
      connected: true,
      total: staff.length,
      active: staff.filter((user) => user.active).length,
      inactive: staff.filter((user) => !user.active).length,
      activeStaff: activeStaff.length,
      assignedStaff: activeStaff.filter((user) => user.outlets.length > 0).length,
      unassignedStaff: activeStaff.filter((user) => user.outlets.length === 0).length,
      pinReady,
      pinPending: activeStaff.length - pinReady,
      departments: [...departmentMap]
        .map(([name, count]) => ({
          name,
          count,
          percentage: assignmentTotal ? Number((count / assignmentTotal * 100).toFixed(1)) : 0,
        }))
        .sort((a, b) => b.count - a.count),
      staff,
      recent: audit.map((item) => ({
        id: item.id,
        name: item.user?.name ?? "System",
        action: item.description,
        at: item.createdAt.toISOString(),
      })),
      roleOptions: ["OWNER", "MANAGER", "STAFF"],
      outletOptions: outlets,
    };
  } catch {
    return empty;
  }
}
