"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "../../../auth";
import { prisma } from "@/lib/prisma";
import { DUTIES } from "@/lib/staff-shift";

export type ShiftState = { error?: string };
const schema = z.object({ duty: z.enum(["ORDER_TAKING", "KITCHEN", "RECEPTION_POS", "INDOOR_BAR_POS", "LOUNGE_POS"]), outletId: z.string().min(1), openingCash: z.coerce.number().min(0).max(100_000_000).default(0), notes: z.string().trim().max(300).optional() });

export async function startStaffShift(_: ShiftState, formData: FormData): Promise<ShiftState> {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId || userId === "local-owner") return { error: "Sign in with an active staff account." };
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the shift details." };
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { propertyId: true, active: true, permissions: true, outlets: { select: { outletId: true } } } });
  if (!user?.active) return { error: "This staff account is inactive." };
  const duty = DUTIES.find(item => item.id === parsed.data.duty)!;
  if (!user.permissions.includes("*") && !user.permissions.includes(duty.permission)) return { error: "This duty is not assigned to your account." };
  if (!user.outlets.some(item => item.outletId === parsed.data.outletId)) return { error: "This service area is not assigned to your account." };
  const paymentDuty = duty.id.endsWith("_POS");
  if (paymentDuty && parsed.data.openingCash < 0) return { error: "Enter the opening cash amount." };
  const terminalId = paymentDuty ? duty.terminal : `MOBILE-${userId.slice(-5).toUpperCase()}`;
  try {
    await prisma.$transaction(async tx => {
      const existing = await tx.shift.findFirst({ where: { userId, endedAt: null }, select: { id: true } });
      if (existing) throw new Error("ACTIVE_SHIFT");
      const shift = await tx.shift.create({ data: { userId, outletId: parsed.data.outletId, duty: duty.id, terminalId, openingCashMinor: BigInt(Math.round(parsed.data.openingCash * 100)), openingNotes: parsed.data.notes || null } });
      await tx.auditLog.create({ data: { propertyId: user.propertyId, userId, module: "Staff Shift", action: "START_SHIFT", status: "Success", entityType: "Shift", entityId: shift.id, description: `Started ${duty.label} shift at ${terminalId}`, after: { duty: duty.id, outletId: parsed.data.outletId, terminalId } } });
    }, { isolationLevel: "Serializable" });
  } catch (error) { return { error: error instanceof Error && error.message === "ACTIVE_SHIFT" ? "You already have an active shift." : "The shift could not be started. Please try again." }; }
  redirect("/staff/home");
}

const closeSchema = z.object({ shiftId: z.string().min(1), countedCash: z.coerce.number().min(0).max(100_000_000), explanation: z.string().trim().max(300).optional() });
export async function closeStaffShift(_: ShiftState, formData: FormData): Promise<ShiftState> {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId || userId === "local-owner") return { error: "Sign in with an active staff account." };
  const parsed = closeSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the closing details." };
  const shift = await prisma.shift.findFirst({ where: { id: parsed.data.shiftId, userId, endedAt: null }, include: { outlet: { select: { propertyId: true, name: true } }, payments: { where: { status: { notIn: ["FAILED", "VOIDED", "REFUNDED"] } }, include: { refunds: true } } } });
  if (!shift) return { error: "No active shift was found." };
  const cash = shift.payments.filter(payment=>payment.method === "CASH");
  const expectedMinor = Number(shift.openingCashMinor) + cash.reduce((sum,payment)=>sum+Number(payment.amountMinor),0) - cash.flatMap(payment=>payment.refunds).reduce((sum,refund)=>sum+Number(refund.amountMinor),0);
  const countedMinor = Math.round(parsed.data.countedCash * 100);
  const varianceMinor = countedMinor - expectedMinor;
  if (varianceMinor !== 0 && (!parsed.data.explanation || parsed.data.explanation.length < 10)) return { error: "Explain the cash difference using at least 10 characters." };
  const now = new Date();
  await prisma.$transaction([
    prisma.shift.update({ where: { id: shift.id }, data: { closingCashMinor: BigInt(countedMinor), closingNotes: parsed.data.explanation || null, closeStatus: "PENDING_REVIEW", submittedAt: now, endedAt: now } }),
    prisma.auditLog.create({ data: { propertyId: shift.outlet.propertyId, userId, module: "Staff Shift", action: "SUBMIT_SHIFT_CLOSE", status: "Pending Review", entityType: "Shift", entityId: shift.id, description: `Submitted shift close at ${shift.outlet.name}`, after: { expectedCashMinor: String(expectedMinor), countedCashMinor: String(countedMinor), varianceMinor: String(varianceMinor) } } }),
    prisma.notification.create({ data: { propertyId: shift.outlet.propertyId, outletId: shift.outletId, type: "APPROVAL", title: `Shift close submitted: ${shift.terminalId}`, body: varianceMinor === 0 ? "Shift closing records are ready for review." : `Cash variance of ${varianceMinor < 0 ? "-" : "+"}₦${Math.abs(varianceMinor/100).toLocaleString("en-NG")} requires review.`, entityType: "ShiftClose", entityId: shift.id } }),
  ]);
  redirect("/staff/start-shift");
}
