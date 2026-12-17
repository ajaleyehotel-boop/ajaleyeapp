import { serviceLocationLabel } from "@/lib/service-location-label";
import "server-only";

import { deletedAccountDomain } from "@/lib/deleted-account";
import { prisma } from "@/lib/prisma";
import { safeOperationalSummary } from "@/lib/manager-safe-data";

export type ManagerStaffMember = {
  id: string;
  staffId: string;
  name: string;
  email: string;
  outlets: string[];
  permissions: string[];
  status: "ACTIVE" | "INACTIVE";
  pinConfigured: boolean;
  lastActivityAt: string | null;
  activity: { id: string; text: string; at: string }[];
};

export type ManagerStaffData = {
  connected: boolean;
  asOf: number;
  staff: ManagerStaffMember[];
  serviceAreas: { location: string; assigned: number; active: number }[];
  activeAccounts: number;
  inactiveAccounts: number;
  assignedStaff: number;
  unassignedStaff: number;
  pinReady: number;
  pinPending: number;
  verifiedActionsToday: number;
};

const empty: ManagerStaffData = {
  connected: false,
  asOf: 0,
  staff: [],
  serviceAreas: [],
  activeAccounts: 0,
  inactiveAccounts: 0,
  assignedStaff: 0,
  unassignedStaff: 0,
  pinReady: 0,
  pinPending: 0,
  verifiedActionsToday: 0,
};

export async function getManagerStaffData(userId: string): Promise<ManagerStaffData> {
  try {
    const manager = userId === "local-owner"
      ? await prisma.user.findFirst({
          where: { role: "OWNER", active: true },
          select: { propertyId: true },
          orderBy: { createdAt: "asc" },
        })
      : await prisma.user.findFirst({
          where: { id: userId, active: true, role: { in: ["OWNER", "MANAGER"] } },
          select: { propertyId: true },
        });

    if (!manager) return empty;

    const now = new Date();
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);

    const [staffRecords, logs] = await Promise.all([
      prisma.user.findMany({
        where: { propertyId: manager.propertyId, role: "STAFF", email: { not: { endsWith: deletedAccountDomain } }, NOT: { permissions: { hasSome: ["pos.login", "kitchen.station", "car-wash.station"] } } },
        select: {
          id: true,
          staffId: true,
          name: true,
          email: true,
          active: true,
          permissions: true,
          transactionPinHash: true,
          outlets: { select: { outlet: { select: { name: true } } } },
        },
        orderBy: [{ active: "desc" }, { name: "asc" }],
        take: 500,
      }),
      prisma.auditLog.findMany({
        where: {
          propertyId: manager.propertyId,
          user: { role: "STAFF" },
          createdAt: { gte: start },
        },
        select: {
          id: true,
          userId: true,
          action: true,
          module: true,
          entityType: true,
          entityId: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 500,
      }),
    ]);

    const staff = staffRecords.map<ManagerStaffMember>((person) => {
      const activity = logs
        .filter((log) => log.userId === person.id)
        .slice(0, 8)
        .map((log) => ({
          id: log.id,
          text: safeOperationalSummary(log),
          at: log.createdAt.toISOString(),
        }));

      return {
        id: person.id,
        staffId: person.staffId ?? "Not assigned",
        name: person.name,
        email: person.email,
        outlets: [...new Set(person.outlets.map(assignment => serviceLocationLabel(assignment.outlet.name)))],
        permissions: person.permissions,
        status: person.active ? "ACTIVE" : "INACTIVE",
        pinConfigured: Boolean(person.transactionPinHash),
        lastActivityAt: activity[0]?.at ?? null,
        activity,
      };
    });

    const locations = [...new Set(staff.flatMap((person) => person.outlets))];
    const activeAccounts = staff.filter((person) => person.status === "ACTIVE").length;
    const assignedStaff = staff.filter((person) => person.outlets.length > 0).length;
    const pinReady = staff.filter((person) => person.status === "ACTIVE" && person.pinConfigured).length;

    return {
      connected: true,
      asOf: now.getTime(),
      staff,
      serviceAreas: locations.map((location) => ({
        location,
        assigned: staff.filter((person) => person.outlets.includes(location)).length,
        active: staff.filter((person) => person.status === "ACTIVE" && person.outlets.includes(location)).length,
      })),
      activeAccounts,
      inactiveAccounts: staff.length - activeAccounts,
      assignedStaff,
      unassignedStaff: staff.length - assignedStaff,
      pinReady,
      pinPending: activeAccounts - pinReady,
      verifiedActionsToday: logs.length,
    };
  } catch {
    return empty;
  }
}
