"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorizationStatus, requireCashHandoverManager } from "@/lib/authorization";
import { expenseOutlets } from "@/lib/expense-outlets";
import { prisma } from "@/lib/prisma";

const expenseSchema = z.object({
  amount: z.string().trim().regex(/^\d{1,10}(?:\.\d{1,2})?$/),
  description: z.string().trim().min(1).max(160),
  reason: z.string().trim().min(1).max(500),
  outlet: z.string().refine(value => Object.hasOwn(expenseOutlets, value)),
});

export async function recordExpense(_previous: { message: string; saved: boolean }, form: FormData) {
  try {
    const account = await requireCashHandoverManager();
    const parsed = expenseSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) {
      return { message: "Enter a valid amount, description, reason and outlet.", saved: false };
    }

    const { amount, outlet, description, reason } = parsed.data;
    const [naira, kobo = ""] = amount.split(".");
    const amountMinor = BigInt(naira) * 100n + BigInt(kobo.padEnd(2, "0"));
    if (amountMinor === 0n) return { message: "Enter an amount greater than zero.", saved: false };

    await prisma.$transaction(async tx => {
      const expense = await tx.dailyExpense.create({
        data: {
          propertyId: account.propertyId,
          recordedBy: account.name,
          outlet: outlet === "SHARED" ? null : outlet,
          amountMinor,
          description,
          reason,
        },
      });
      await tx.auditLog.create({
        data: {
          propertyId: account.propertyId,
          userId: account.id,
          action: "RECORD_EXPENSE",
          module: "Expenses",
          status: "SUCCESS",
          entityType: "DailyExpense",
          entityId: expense.id,
          description: `Recorded expense · ${description}`,
          after: { amountMinor: amountMinor.toString(), outlet, reason },
        },
      });
    });
  } catch (error) {
    return {
      message: authorizationStatus(error) ? "Sign in as a manager to record expenses." : "Could not save the expense. Try again.",
      saved: false,
    };
  }

  revalidatePath("/manager/expenses");
  revalidatePath("/owner/pos");
  return { message: "Expense recorded.", saved: true };
}
