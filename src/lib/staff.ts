import "server-only";
import { prisma } from "@/lib/prisma";
import { requireOwnerFinancialAccess } from "@/lib/authorization";
import { businessRangeBounds } from "@/lib/date-range";
import { netOrderMinor } from "@/lib/accounting";

const empty = { connected: false, total: 0, active: 0, inactive: 0, present: 0, notClockedIn: 0, departments: [] as { name: string; count: number; percentage: number }[], staff: [] as StaffRow[], recent: [] as { id: string; name: string; action: string; at: string }[], roleOptions: [] as string[], outletOptions: [] as { id: string; name: string }[] };
type StaffRow = { id: string; staffId: string; name: string; email: string; role: string; active: boolean; outlets: string[]; present: boolean; shiftStartedAt: string | null; salesMinor: number; orders: number };

export async function getStaffOverview(filters: { q?: string; role?: string; status?: string; outlet?: string } = {}) {
  try {
    const { propertyId } = await requireOwnerFinancialAccess();
    const today = businessRangeBounds("today"), month = businessRangeBounds("month");
    const [users, outlets, audit] = await Promise.all([
      prisma.user.findMany({
        where: { propertyId, ...(filters.q ? { OR: [{ name: { contains: filters.q, mode: "insensitive" } }, { email: { contains: filters.q, mode: "insensitive" } }, { staffId: { contains: filters.q, mode: "insensitive" } }] } : {}), ...(filters.role && ["OWNER", "MANAGER", "STAFF"].includes(filters.role) ? { role: filters.role as "OWNER" | "MANAGER" | "STAFF" } : {}), ...(filters.status === "active" ? { active: true } : filters.status === "inactive" ? { active: false } : {}), ...(filters.outlet ? { outlets: { some: { outletId: filters.outlet } } } : {}) },
        include: { outlets: { include: { outlet: { select: { id: true, name: true } } } }, shifts: { where: { startedAt: { gte: today.start, lt: today.end } }, orderBy: { startedAt: "desc" }, take: 1 }, orders: { where: { status: "COMPLETED", completedAt: { gte: month.start, lt: month.end } }, select: { totalMinor: true, refunds: { select: { amountMinor: true } } } } },
        orderBy: [{ active: "desc" }, { name: "asc" }], take: 250,
      }),
      prisma.outlet.findMany({ where: { propertyId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      prisma.auditLog.findMany({ where: { propertyId, module: { in: ["STAFF", "AUTH"] } }, include: { user: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 8 }),
    ]);
    const staff: StaffRow[] = users.map(user => { const shift = user.shifts[0], present = Boolean(shift && !shift.endedAt); return { id: user.id, staffId: user.staffId ?? "Not assigned", name: user.name, email: user.email, role: user.role, active: user.active, outlets: user.outlets.map(item => item.outlet.name), present, shiftStartedAt: shift?.startedAt.toISOString() ?? null, salesMinor: user.orders.reduce((sum, order) => sum + Number(netOrderMinor(order)), 0), orders: user.orders.length }; });
    const departmentMap = new Map<string, number>();
    for (const user of users) for (const assignment of user.outlets) departmentMap.set(assignment.outlet.name, (departmentMap.get(assignment.outlet.name) ?? 0) + 1);
    const total = users.length, present = staff.filter(user => user.present).length;
    return { connected: true, total, active: staff.filter(user => user.active).length, inactive: staff.filter(user => !user.active).length, present, notClockedIn: Math.max(0, staff.filter(user => user.active).length - present), departments: [...departmentMap].map(([name, count]) => ({ name, count, percentage: total ? Number((count / total * 100).toFixed(1)) : 0 })).sort((a, b) => b.count - a.count), staff, recent: audit.map(item => ({ id: item.id, name: item.user?.name ?? "System", action: item.description, at: item.createdAt.toISOString() })), roleOptions: ["OWNER", "MANAGER", "STAFF"], outletOptions: outlets };
  } catch { return empty; }
}
