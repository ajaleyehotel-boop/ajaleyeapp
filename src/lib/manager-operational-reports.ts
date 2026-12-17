import { serviceLocationLabel } from "@/lib/service-location-label";
import "server-only";

import { prisma } from "@/lib/prisma";
import { businessRangeBounds } from "@/lib/date-range";

export type OperationalDepartment = {
  name: string;
  ordered: number;
  prepared: number;
  served: number;
  averageMinutes: number;
  targetMinutes: number;
  onTime: number;
  delayed: number;
};

export type ManagerOperationalReportsData = {
  connected: boolean;
  asOf: number;
  completedOrders: number;
  onTimeService: number;
  averagePreparation: number;
  occupancy: { occupied: number; available: number; cleaning: number; outOfService: number; total: number };
  openExceptions: number;
  departments: OperationalDepartment[];
  laundry: { active: number; overdue: number };
  hall: { upcoming: number; tasksDue: number };
  stock: { low: number; out: number };
  staff: { activeAccounts: number; assignedAccounts: number; unassignedAccounts: number; verifiedActions: number };
  delays: { id: string; reference: string; location: string; staff: string; minutes: number }[];
};

const empty: ManagerOperationalReportsData = {
  connected: false,
  asOf: 0,
  completedOrders: 0,
  onTimeService: 0,
  averagePreparation: 0,
  occupancy: { occupied: 0, available: 0, cleaning: 0, outOfService: 0, total: 0 },
  openExceptions: 0,
  departments: [],
  laundry: { active: 0, overdue: 0 },
  hall: { upcoming: 0, tasksDue: 0 },
  stock: { low: 0, out: 0 },
  staff: { activeAccounts: 0, assignedAccounts: 0, unassignedAccounts: 0, verifiedActions: 0 },
  delays: [],
};

export async function getManagerOperationalReports(userId: string): Promise<ManagerOperationalReportsData> {
  try {
    const user = userId === "local-owner"
      ? await prisma.user.findFirst({ where: { role: "OWNER", active: true }, select: { propertyId: true }, orderBy: { createdAt: "asc" } })
      : await prisma.user.findFirst({ where: { id: userId, active: true, role: { in: ["OWNER", "MANAGER"] } }, select: { propertyId: true } });
    if (!user) return empty;

    const range = businessRangeBounds("today");
    const now = new Date();
    const [orders, rooms, laundry, halls, stock, staffAccounts, verifiedActions, variances] = await Promise.all([
      prisma.order.findMany({
        where: {
          outlet: { propertyId: user.propertyId },
          createdAt: { gte: range.start, lt: range.end },
          status: { notIn: ["DRAFT", "VOIDED", "CANCELLED"] },
        },
        select: {
          id: true,
          reference: true,
          status: true,
          createdAt: true,
          completedAt: true,
          serviceLocation: true,
          outlet: { select: { name: true, type: true } },
          staff: { select: { name: true } },
          items: { select: { quantity: true, destination: true } },
        },
        take: 500,
      }),
      prisma.room.findMany({ where: { outlet: { propertyId: user.propertyId } }, select: { status: true } }),
      prisma.laundryOrder.findMany({ where: { propertyId: user.propertyId, status: { notIn: ["DELIVERED", "CANCELLED"] } }, select: { status: true, dueAt: true } }),
      prisma.hallBooking.findMany({ where: { propertyId: user.propertyId, startsAt: { gte: now }, status: { not: "CANCELLED" } }, select: { id: true }, take: 100 }),
      prisma.inventoryItem.findMany({ where: { outlet: { propertyId: user.propertyId } }, select: { quantity: true, reorderLevel: true } }),
      prisma.user.findMany({
        where: {
          propertyId: user.propertyId,
          role: "STAFF",
          active: true,
          NOT: { permissions: { hasSome: ["pos.login", "kitchen.station"] } },
        },
        select: { id: true, outlets: { select: { outletId: true } } },
      }),
      prisma.auditLog.count({
        where: {
          propertyId: user.propertyId,
          createdAt: { gte: range.start, lt: range.end },
          user: {
            role: { in: ["STAFF", "MANAGER"] },
            NOT: { permissions: { hasSome: ["pos.login", "kitchen.station"] } },
          },
        },
      }),
      prisma.varianceCase.count({ where: { propertyId: user.propertyId, status: { in: ["PENDING_REVIEW", "RESPONSE_SUBMITTED"] } } }),
    ]);

    const completed = orders.filter((order) => order.status === "COMPLETED" && order.completedAt);
    const minutes = (order: typeof orders[number]) => Math.max(0, Math.round(((order.completedAt ?? now).getTime() - order.createdAt.getTime()) / 60_000));
    const definitions = [
      { name: "Kitchen", test: (order: typeof orders[number]) => order.items.some((item) => item.destination === "KITCHEN"), target: 20 },
      { name: "Bar Services", test: (order: typeof orders[number]) => ["BAR","LOUNGE"].includes(order.outlet.type), target: 8 },
    ];
    const departments = definitions.map((definition) => {
      const all = orders.filter(definition.test);
      const done = completed.filter(definition.test);
      const ordered = all.reduce((sum, order) => sum + order.items.reduce((quantity, item) => quantity + Number(item.quantity), 0), 0);
      const served = done.reduce((sum, order) => sum + order.items.reduce((quantity, item) => quantity + Number(item.quantity), 0), 0);
      const averageMinutes = done.length ? Math.round(done.reduce((sum, order) => sum + minutes(order), 0) / done.length) : 0;
      const onTime = done.length ? Math.round(done.filter((order) => minutes(order) <= definition.target).length / done.length * 100) : 100;
      return { name: definition.name, ordered, prepared: served, served, averageMinutes, targetMinutes: definition.target, onTime, delayed: all.filter((order) => !order.completedAt && minutes(order) > definition.target).length };
    });
    const averagePreparation = completed.length ? Math.round(completed.reduce((sum, order) => sum + minutes(order), 0) / completed.length) : 0;
    const onTimeService = completed.length ? Math.round(completed.filter((order) => minutes(order) <= 20).length / completed.length * 100) : 100;
    const occupancy = {
      occupied: rooms.filter((room) => room.status === "OCCUPIED").length,
      available: rooms.filter((room) => room.status === "AVAILABLE").length,
      cleaning: rooms.filter((room) => room.status === "CLEANING").length,
      outOfService: rooms.filter((room) => room.status === "OUT_OF_SERVICE").length,
      total: rooms.length,
    };
    const low = stock.filter((item) => item.quantity.gt(0) && item.quantity.lte(item.reorderLevel)).length;
    const out = stock.filter((item) => item.quantity.lte(0)).length;
    const assignedAccounts = staffAccounts.filter((account) => account.outlets.length > 0).length;

    return {
      connected: true,
      asOf: now.getTime(),
      completedOrders: completed.length,
      onTimeService,
      averagePreparation,
      occupancy,
      openExceptions: variances + low + out + laundry.filter((order) => order.dueAt < now).length,
      departments,
      laundry: { active: laundry.length, overdue: laundry.filter((order) => order.dueAt < now).length },
      hall: { upcoming: halls.length, tasksDue: 0 },
      stock: { low, out },
      staff: {
        activeAccounts: staffAccounts.length,
        assignedAccounts,
        unassignedAccounts: staffAccounts.length - assignedAccounts,
        verifiedActions,
      },
      delays: orders
        .filter((order) => !order.completedAt && minutes(order) > 8)
        .sort((left, right) => minutes(right) - minutes(left))
        .slice(0, 8)
        .map((order) => ({ id: order.id, reference: order.reference, location: serviceLocationLabel(order.serviceLocation,serviceLocationLabel(order.outlet.name)), staff: order.staff.name, minutes: minutes(order) })),
    };
  } catch {
    return empty;
  }
}
