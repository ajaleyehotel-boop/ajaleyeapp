"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCashHandoverManager } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";
import { salesOutlets } from "@/lib/sales-attribution";
import { orderDateKey } from "@/lib/staff-order-view";

const fields = z.object({
  outlet: z.enum(salesOutlets),
  day: z.iso.date(),
  value: z.string().trim().regex(/^\d{1,10}(?:\.\d{1,2})?$/),
});

export async function saveStockValuation(_state: string, form: FormData) {
  const parsed = fields.safeParse(Object.fromEntries(form));
  if (!parsed.success || parsed.data.day > orderDateKey(new Date().toISOString())) {
    return "Enter a valid count date and stock value.";
  }
  try {
    const account = await requireCashHandoverManager();
    const { outlet, day, value } = parsed.data;
    const [naira, kobo = ""] = value.split(".");
    const valueMinor = BigInt(naira) * 100n + BigInt(kobo.padEnd(2, "0"));
    const key = { propertyId: account.propertyId, outlet, day };
    await prisma.$transaction(async tx => {
      await tx.stockValuation.upsert({ where: { propertyId_outlet_day: key }, create: { ...key, valueMinor }, update: { valueMinor } });
      await tx.auditLog.create({ data: {
        propertyId: account.propertyId, userId: account.id, module: "Inventory", action: "SAVE_STOCK_VALUATION",
        status: "SUCCESS", description: `Saved closing stock value for ${outlet} on ${day}`,
        after: { valueMinor: valueMinor.toString() },
      } });
    });
  } catch {
    return "Unable to save the stock value. Check your manager sign-in and try again.";
  }
  revalidatePath("/manager/car-wash/financials");
  revalidatePath("/owner/car-wash/financials");
  revalidatePath("/owner/dashboard");
  return "Closing stock value saved.";
}
