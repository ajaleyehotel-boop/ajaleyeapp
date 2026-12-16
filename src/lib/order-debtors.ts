import "server-only";
import { isMoneyReceived, netOrderMinor, orderBalance } from "@/lib/accounting";
import { prisma } from "@/lib/prisma";

const lodgingStayStatuses = ["PENDING", "CONFIRMED", "CHECKED_IN", "CHECKED_OUT"] as const;
const lodgingBills = {
  serviceType: "LODGING",
  status: { in: ["OPEN", "COMPLETED"] as ("OPEN" | "COMPLETED")[] },
  reservation: { status: { in: [...lodgingStayStatuses] } },
};

export async function listOrderDebtors(propertyId: string, staffId?: string, includeReceptionDebts = false, omitLodging = false) {
  const records = await prisma.orderDebt.findMany({
    where: {
      order: {
        outlet: { propertyId },
        ...(omitLodging ? { NOT: lodgingBills } : {}),
        ...(staffId ? includeReceptionDebts
          ? { OR: [{ staffId }, { reservation: { status: "CHECKED_OUT" } }] }
          : { staffId } : {}),
        status: { notIn: ["CANCELLED", "VOIDED", "DRAFT"] },
      },
    },
    orderBy: { recordedAt: "desc" },
    take: 250,
    include: {
      order: {
        select: {
          reference: true, totalMinor: true, createdAt: true, staff: { select: { name: true } },
          refunds: { select: { amountMinor: true } },
          payments: { select: { method: true, status: true, amountMinor: true, refunds: { select: { amountMinor: true } } } },
        },
      },
    },
  });
  return records.flatMap(record => {
    const balance = orderBalance(record.order);
    return balance === 0n ? [] : [{
      id: record.orderId, reference: record.order.reference, orderedAt: record.order.createdAt.toISOString(),
      recordedAt: record.recordedAt.toISOString(), customer: record.customerName, phone: record.phone, email: record.email,
      amount: Number(balance), staff: record.order.staff.name, promisedDate: record.promisedDate.toISOString().slice(0, 10),
    }];
  });
}

export type OrderDebtor = Awaited<ReturnType<typeof listOrderDebtors>>[number];

export async function listLodgingBalances(propertyId: string) {
  const orders = await prisma.order.findMany({
    where: { ...lodgingBills, outlet: { propertyId } },
    select: {
      totalMinor: true,
      refunds: { select: { amountMinor: true } },
      payments: { select: { method: true, status: true, amountMinor: true, refunds: { select: { amountMinor: true } } } },
      debt: { select: { promisedDate: true } },
      reservation: { select: { id: true, reference: true, status: true,
        guest: { select: { name: true, phone: true } },
        room: { select: { number: true, displayName: true } },
      } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return summarizeLodgingBalances(orders);
}

type LodgingBalanceInput = Parameters<typeof orderBalance>[0] & {
  debt: { promisedDate: Date } | null;
  reservation: { id: string; reference: string; status: string; guest: { name: string; phone: string | null };
    room: { number: string; displayName: string | null } } | null;
};

export function summarizeLodgingBalances(orders: LodgingBalanceInput[]) {
  const stays = new Map<string, {
    id: string; reference: string; status: string; guest: string; phone: string | null; room: string;
    charged: number; paid: number; balance: number; promisedDate: Date | null;
  }>();
  for (const order of orders) {
    const stay = order.reservation;
    if (!stay) continue;
    const row = stays.get(stay.id) ?? {
      id: stay.id, reference: stay.reference, status: stay.status, guest: stay.guest.name, phone: stay.guest.phone,
      room: stay.room.displayName || stay.room.number, charged: 0, paid: 0, balance: 0, promisedDate: null,
    };
    row.charged += Number(netOrderMinor(order));
    row.paid += Number(order.payments.filter(payment => isMoneyReceived(payment.method, payment.status))
      .reduce((total, payment) => total + payment.amountMinor - payment.refunds.reduce((sum, refund) => sum + refund.amountMinor, 0n), 0n));
    const balance = Number(orderBalance(order));
    row.balance += balance;
    const promisedDate = order.debt?.promisedDate;
    if (balance > 0 && promisedDate && (!row.promisedDate || promisedDate < row.promisedDate)) row.promisedDate = promisedDate;
    stays.set(stay.id, row);
  }
  return [...stays.values()].filter(stay => stay.balance > 0);
}
