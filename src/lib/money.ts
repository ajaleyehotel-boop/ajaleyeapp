import "server-only";
import { prisma } from "@/lib/prisma";
import { dashboardBounds, type DashboardRange } from "@/lib/dashboard";
import { isMoneyReceived, percentageChange } from "@/lib/accounting";
import { requireOwnerFinancialAccess } from "@/lib/authorization";

const empty = { connected: false, totalReceivedMinor: 0, previousReceivedMinor: 0, changePercent: null as number | null, methods: { CASH: 0, BANK_TRANSFER: 0, POS_CARD: 0, ONLINE: 0, ROOM_CHARGE: 0, COMPLIMENTARY: 0 }, recentPayments: [] as { id: string; time: string; outlet: string; method: string; reference: string; amountMinor: number; status: string; staff: string; customer: string }[], cashInTillMinor: 0, awaitingTransfersMinor: 0, awaitingTransfersCount: 0, unsettledPosMinor: 0, unsettledPosCount: 0, outstandingRoomMinor: 0, outstandingRoomCount: 0, movements: [] as { id: string; time: string; reference: string; from: string; to: string; type: string; amountMinor: number; status: string; staff: string }[] };

export async function getMoneyData(range: DashboardRange = "today") {
  const owner = await requireOwnerFinancialAccess();
  try {
    const propertyId = owner.propertyId;
    const bounds = dashboardBounds(range);
    const current = await prisma.payment.findMany({ where: { outlet: { propertyId }, createdAt: { gte: bounds.start, lt: bounds.end }, status: { notIn: ["FAILED", "VOIDED", "REFUNDED"] } }, include: { outlet: { select: { name: true } }, staff: { select: { name: true } }, order: { select: { guest: { select: { name: true } } } } }, orderBy: { createdAt: "desc" } });
    const previous = await prisma.payment.findMany({ where: { outlet: { propertyId }, createdAt: { gte: bounds.previousStart, lt: bounds.previousEnd }, status: { notIn: ["FAILED", "VOIDED", "REFUNDED"] } }, select: { method: true, status: true, amountMinor: true } });
    const movements = await prisma.cashMovement.findMany({ where: { outlet: { propertyId }, createdAt: { gte: bounds.start, lt: bounds.end } }, include: { staff: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 25 });
    const methods = { ...empty.methods };
    for (const payment of current) methods[payment.method] += Number(payment.amountMinor);
    const totalReceivedMinor = current.filter((payment) => isMoneyReceived(payment.method, payment.status)).reduce((sum, payment) => sum + Number(payment.amountMinor), 0);
    const previousReceivedMinor = previous.filter((payment) => isMoneyReceived(payment.method, payment.status)).reduce((sum, payment) => sum + Number(payment.amountMinor), 0);
    const completedMovements = movements.filter((movement) => movement.status === "COMPLETED");
    const cashPaidOut = completedMovements.filter((movement) => ["CASH_DEPOSIT", "BANK_DEPOSIT"].includes(movement.type)).reduce((sum, movement) => sum + Number(movement.amountMinor), 0);
    const cashAdded = completedMovements.filter((movement) => movement.type === "CASH_WITHDRAWAL").reduce((sum, movement) => sum + Number(movement.amountMinor), 0);
    const pendingTransfers = current.filter((payment) => payment.method === "BANK_TRANSFER" && ["PENDING", "RECORDED"].includes(payment.status));
    const unsettledPos = current.filter((payment) => payment.method === "POS_CARD" && payment.status !== "SETTLED");
    const roomCharges = current.filter((payment) => payment.method === "ROOM_CHARGE" && payment.status !== "SETTLED");
    return {
      connected: true, totalReceivedMinor, previousReceivedMinor, changePercent: percentageChange(totalReceivedMinor, previousReceivedMinor), methods,
      recentPayments: current.slice(0, 12).map((payment) => ({ id: payment.id, time: payment.createdAt.toISOString(), outlet: payment.outlet.name, method: payment.method, reference: payment.reference, amountMinor: Number(payment.amountMinor), status: payment.status, staff: payment.staff.name, customer: payment.order.guest?.name ?? "Walk-in" })),
      cashInTillMinor: Math.max(0, methods.CASH - cashPaidOut + cashAdded),
      awaitingTransfersMinor: pendingTransfers.reduce((sum, payment) => sum + Number(payment.amountMinor), 0), awaitingTransfersCount: pendingTransfers.length,
      unsettledPosMinor: unsettledPos.reduce((sum, payment) => sum + Number(payment.amountMinor), 0), unsettledPosCount: unsettledPos.length,
      outstandingRoomMinor: roomCharges.reduce((sum, payment) => sum + Number(payment.amountMinor), 0), outstandingRoomCount: roomCharges.length,
      movements: movements.map((movement) => ({ id: movement.id, time: movement.createdAt.toISOString(), reference: movement.reference, from: movement.fromLocation, to: movement.toLocation, type: movement.type, amountMinor: Number(movement.amountMinor), status: movement.status, staff: movement.staff.name })),
    };
  } catch { return empty; }
}
