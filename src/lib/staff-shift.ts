import "server-only";
import { auth } from "../../auth";
import { prisma } from "@/lib/prisma";

export const DUTIES = [
  { id: "ORDER_TAKING", label: "Order Taking", permission: "order.create", terminal: "Personal device", description: "Take customer orders across your assigned service areas." },
  { id: "KITCHEN", label: "Kitchen", permission: "kitchen.record_production", terminal: "Kitchen station", description: "Record food preparation and kitchen production." },
  { id: "RECEPTION_POS", label: "Reception POS", permission: "payment.reception", terminal: "RCP-01", description: "Handle authorised reception payments and guest charges." },
  { id: "INDOOR_BAR_POS", label: "Bar Services POS · IBR-01", permission: "payment.indoor_bar", terminal: "IBR-01", description: "Process Bar Services payments at its registered terminal." },
  { id: "LOUNGE_POS", label: "Bar Services POS · LNG-01", permission: "payment.lounge", terminal: "LNG-01", description: "Process Bar Services payments at its registered terminal." },
] as const;

export async function getStaffShiftSetup() {
  const session = await auth("staff");
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id || id === "local-owner") return null;
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true, name: true, staffId: true, role: true, active: true, permissions: true, outlets: { select: { outlet: { select: { id: true, name: true, type: true, code: true } } } } } });
  if (!user?.active || user.role === "OWNER") return null;
  const activeShift = await prisma.shift.findFirst({ where: { userId: user.id, endedAt: null }, select: { id: true } });
  return { user, activeShift, duties: DUTIES.map(duty => ({ ...duty, assigned: user.permissions.includes("*") || user.permissions.includes(duty.permission) })) };
}
