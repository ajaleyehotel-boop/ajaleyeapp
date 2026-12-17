import "server-only";
import type { Prisma } from "@prisma/client";

export const staffCashReceiptAction = "RECEIVE_STAFF_DAILY_CASH";

export function staffCashReceipts(db: Prisma.TransactionClient, propertyId: string, employeeId?: string, day?: string, range?: { start: Date; end: Date }) {
  return db.auditLog.findMany({
    where: {
      propertyId, action: staffCashReceiptAction, status: "Success",
      ...(day ? { entityId: day } : {}),
      ...(range ? { createdAt: { gte: range.start, lt: range.end } } : {}),
      ...(employeeId ? { after: { path: ["employeeId"], equals: employeeId } } : {}),
    },
    select: { id: true, entityId: true, createdAt: true, after: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}

export type CashReceiptDetails = {
  employeeId: string; employeeName: string; employeeCode: string | null;
  managerName: string; station: string | null; amountMinor: number;
  netCashMinor: number; remainingMinor: number; note: string | null;
};
