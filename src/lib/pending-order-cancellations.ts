import type { Prisma } from "@prisma/client";

export const pendingOrderCancellations = {
  entityType: "Order",
  status: "Pending",
  OR: [
    { action: "REQUEST_CANCELLATION" },
    { action: "REQUEST_ORDER_EDIT", after: { path: ["correction", "change", "quantity"], equals: 0 } },
  ],
} satisfies Prisma.AuditLogWhereInput;
