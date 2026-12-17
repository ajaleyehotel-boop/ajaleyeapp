import "server-only";

import { activityBounds, activityFilter } from "@/lib/staff-activity-range";
import { prisma } from "@/lib/prisma";
import { staffCashReceipts, type CashReceiptDetails } from "@/lib/staff-daily-cash-handover";

export type CashHandoverParams = { period?: string; from?: string; to?: string; year?: string; staff?: string };
export type CashHandoverRow = CashReceiptDetails & { id: string; at: string; businessDay: string };

export function summarizeCashHandovers(receipts: CashHandoverRow[]) {
  const groups = new Map<string, {
    id: string; businessDay: string; employeeName: string; employeeCode: string | null; count: number; received: number;
  }>();
  let total = 0;
  for (const row of receipts) {
    const id = `${row.businessDay}:${row.employeeId}`;
    const group = groups.get(id) ?? {
      id, businessDay: row.businessDay, employeeName: row.employeeName, employeeCode: row.employeeCode, count: 0, received: 0,
    };
    group.count++;
    group.received += row.amountMinor;
    total += row.amountMinor;
    groups.set(id, group);
  }
  return { total, daily: [...groups.values()] };
}

export async function cashHandoverReport(propertyId: string, params: CashHandoverParams) {
  const parsed = activityFilter.safeParse({
    period: params.period ?? "today", from: params.from || undefined, to: params.to || undefined,
    year: params.year ? Number(params.year) : undefined,
  });
  const filter = parsed.success ? parsed.data : { period: "today" as const };
  const { start, end } = activityBounds(filter);
  const [records, staff] = await Promise.all([
    staffCashReceipts(prisma, propertyId, undefined, undefined, { start, end }),
    prisma.user.findMany({
      where: { propertyId, role: { in: ["STAFF", "MANAGER"] }, NOT: { permissions: { hasSome: ["pos.login", "kitchen.station"] } } },
      select: { id: true, name: true, staffId: true },
    }),
  ]);
  const periodReceipts: CashHandoverRow[] = records.flatMap(row => {
    const details = row.after as CashReceiptDetails | null;
    if (!details || typeof details.employeeId !== "string" || typeof details.amountMinor !== "number") return [];
    return [{ ...details, id: row.id, at: row.createdAt.toISOString(), businessDay: row.entityId ?? row.createdAt.toISOString() }];
  });
  const staffById = new Map(staff.map(person => [person.id, person]));
  for (const row of periodReceipts) {
    if (!staffById.has(row.employeeId)) {
      staffById.set(row.employeeId, { id: row.employeeId, name: row.employeeName, staffId: row.employeeCode });
    }
  }
  const selectedStaff = params.staff && staffById.has(params.staff) ? params.staff : "";
  const receipts = selectedStaff ? periodReceipts.filter(row => row.employeeId === selectedStaff) : periodReceipts;
  const staffOptions = [...staffById.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return {
    filter, selectedStaff, staffOptions, invalid: !parsed.success, start: start.toISOString(),
    end: new Date(end.getTime() - 1).toISOString(), receipts, ...summarizeCashHandovers(receipts),
  };
}
