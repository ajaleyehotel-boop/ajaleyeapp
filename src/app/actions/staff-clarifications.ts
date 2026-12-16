"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth } from "../../../auth";
import { prisma } from "@/lib/prisma";

const schema = z.object({ caseId: z.string().min(1), explanation: z.string().trim().min(10, "Please provide a clear explanation of at least 10 characters.").max(500) });

export async function submitVarianceExplanation(formData: FormData) {
  const session = await auth("staff");
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId || userId === "local-owner") return;
  const parsed = schema.safeParse({ caseId: formData.get("caseId"), explanation: formData.get("explanation") });
  if (!parsed.success) return;
  const item = await prisma.varianceCase.findFirst({ where: { id: parsed.data.caseId, salesStaffId: userId, status: "PENDING_REVIEW", salesResponse: null }, include: { property: { select: { id: true } }, outlet: { select: { id: true } } } });
  if (!item) return;
  await prisma.$transaction([
    prisma.varianceCase.update({ where: { id: item.id }, data: { salesResponse: parsed.data.explanation, respondedAt: new Date(), status: "RESPONSE_SUBMITTED" } }),
    prisma.auditLog.create({ data: { propertyId: item.property.id, userId, module: "Staff Clarifications", action: "SUBMIT_VARIANCE_EXPLANATION", status: "Pending Review", entityType: "VarianceCase", entityId: item.id, description: `Submitted an explanation for ${item.reference}`, after: { status: "RESPONSE_SUBMITTED" } } }),
    prisma.notification.create({ data: { propertyId: item.property.id, outletId: item.outlet?.id, type: "APPROVAL", title: `Variance response: ${item.reference}`, body: "The responsible staff member submitted an explanation for manager review.", entityType: "VarianceCase", entityId: item.id } }),
  ]);
  revalidatePath("/staff/clarifications");
  revalidatePath("/staff/home");
}
