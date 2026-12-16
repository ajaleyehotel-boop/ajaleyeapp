import type { Prisma } from "@prisma/client";

export const activeOrderFilter = {
  status: { in: ["OPEN", "SENT_TO_KITCHEN", "READY"] },
  completedAt: null,
} satisfies Prisma.OrderWhereInput;
