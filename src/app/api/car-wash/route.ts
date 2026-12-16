import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { authorizationStatus } from "@/lib/authorization";
import { orderBalance } from "@/lib/accounting";
import { carWashAccess } from "@/lib/car-wash-access";
import { getCarWashData } from "@/lib/car-wash-data";
import { carWashResources, carWashServiceType, carWashStages, nextWashStage, washCanClose } from "@/lib/car-wash-policy";
import { emitOperationalEvents, operationalAudience } from "@/lib/operational-events";
import { prisma } from "@/lib/prisma";
import { serviceActor } from "@/lib/staff-service-actor";
import { staffPaymentMethods } from "@/lib/staff-payment-method";
import { orderDateKey } from "@/lib/staff-order-view";
import { carWashHandoverHistory, carWashTillTotals } from "@/lib/car-wash-handover";
import { readPasswordRequest } from "@/lib/password-request";
import { latestCarWashQueueReset, verifyOfflineWashCatalog } from "@/lib/car-wash-offline";

const portalSchema = z.enum(["owner", "manager", "staff"]);
const periodSchema = z.enum(["today", "yesterday", "week", "month", "year", "all"]);
const money = z.number().int().safe().positive().max(10_000_000_000);
const litres = z.number().min(0).max(999_999_999).refine(value => new Prisma.Decimal(value).decimalPlaces() <= 3);
const id = z.string().min(1).max(100);
const reference = z.string().trim().max(100).transform(value => value || undefined).optional();
const stockCorrection = z.object({ entryId: id, reason: z.string().trim().min(2).max(160) });
const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("CREATE_JOB"), rateId: id, agreedPriceMinor: money.optional(), vehicleRef: z.string().trim().max(24).optional() }),
  z.object({ action: z.literal("ADVANCE_JOB"), jobId: id, expectedStage: z.enum(carWashStages) }),
  z.object({ action: z.literal("FINISH_JOB"), jobId: id, expectedStage: z.enum(["QUEUED", "WASHING", "READY"]) }),
  z.object({ action: z.literal("SUBMIT_HANDOVER"), day: z.iso.date(), countedMinor: money.or(z.literal(0)), expectedMinor: z.number().int().safe() }),
  z.object({ action: z.literal("CONFIRM_HANDOVER"), day: z.iso.date(), receivedMinor: money.or(z.literal(0)) }),
  z.object({ action: z.literal("PAY_JOB"), jobId: id, method: z.enum(staffPaymentMethods), amountMinor: money, confirmed: z.literal(true), reference }),
  z.object({
    action: z.literal("SAVE_DEBT"), jobId: id, name: z.string().trim().min(2).max(120),
    phone: z.string().trim().max(30).refine(value => /^\+?[0-9 ()-]+$/.test(value) && /^\d{7,15}$/.test(value.replace(/\D/g, ""))),
    email: z.email().max(180).optional(), promisedDate: z.iso.date().optional(),
  }),
  z.object({ action: z.literal("SAVE_RATE"), rateId: id.optional(), name: z.string().trim().min(2).max(70), priceMinor: money }),
  z.object({ action: z.literal("REMOVE_RATE"), rateId: id }),
  stockCorrection.extend({ action: z.literal("EDIT_STOCK"), litres, costMinor: money.optional(), paidFromTill: z.boolean().optional(), note: z.string().trim().max(300).optional() }),
  stockCorrection.extend({ action: z.literal("REMOVE_STOCK") }),
  z.object({ action: z.literal("REQUEST_RESTOCK"), resource: z.enum(carWashResources) }),
  z.object({
    action: z.literal("RECORD_STOCK"), resource: z.enum(carWashResources),
    type: z.enum(["PURCHASE", "COUNT", "OIL_CHANGE"]), litres,
    costMinor: money.optional(), alertLitres: litres.optional(), paidFromTill: z.boolean().optional(), note: z.string().trim().max(300).optional(),
  }),
]);

const envelope = z.object({
  portal: portalSchema, requestId: z.uuid(), payload: actionSchema,
  verificationToken: z.string().min(1).optional(), deviceId: z.string().min(1).max(80).optional(),
  offline: z.object({ grant: z.string().min(1).max(35_000), recordedAt: z.iso.datetime() }).optional(),
});

const response = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

class WashError extends Error {}
class OfflineQueueResetError extends Error {}

function handleError(error: unknown) {
  const status = authorizationStatus(error);
  if (status) return response({ error: "Sign in to an authorized Ajaleye portal." }, status);
  if (error instanceof WashError) return response({ error: error.message }, 400);
  if (error instanceof OfflineQueueResetError) {
    return response({ error: "This test entry was cleared and cannot sync. Refresh the offline register.", code: "OFFLINE_QUEUE_RESET" }, 409);
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
    return response({ error: "This entry conflicts with another update. Refresh and try again." }, 409);
  }
  return response({ error: "The car wash service is temporarily unavailable. Try again." }, 503);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const portal = portalSchema.safeParse(url.searchParams.get("portal"));
  const period = periodSchema.safeParse(url.searchParams.get("period") ?? "today");
  const day = z.iso.date().optional().safeParse(url.searchParams.get("handoverDay") ?? undefined);
  if (!portal.success || !period.success || !day.success) return response({ error: "Choose a valid portal and period." }, 400);

  try {
    const { propertyId, managerId } = await carWashAccess(portal.data);
    if (url.searchParams.has("handoverFrom") || url.searchParams.has("handoverTo")) {
      const range = z.object({ from: z.iso.date(), to: z.iso.date() }).safeParse({
        from: url.searchParams.get("handoverFrom"), to: url.searchParams.get("handoverTo"),
      });
      if (!range.success || range.data.from > range.data.to || range.data.to > orderDateKey(new Date().toISOString())) {
        return response({ error: "Choose a valid handover date range ending today or earlier." }, 400);
      }
      return response({ rows: await carWashHandoverHistory(prisma, propertyId, range.data.from, range.data.to) });
    }
    return response(await getCarWashData(propertyId, !!managerId, period.data, day.data));
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  const parsed = envelope.safeParse(await readPasswordRequest(request, 40_000).catch(() => null));
  if (!parsed.success) return response({ error: "Check the car wash details and try again." }, 400);
  const { portal, requestId, payload, verificationToken, deviceId, offline } = parsed.data;

  try {
    const { propertyId, managerId, staffContext, managementRole } = await carWashAccess(portal);
    const managementOnly = ["SAVE_RATE", "REMOVE_RATE", "RECORD_STOCK", "EDIT_STOCK", "REMOVE_STOCK", "REQUEST_RESTOCK", "CONFIRM_HANDOVER"].includes(payload.action);
    if (payload.action === "CONFIRM_HANDOVER" && (portal !== "manager" || managementRole !== "MANAGER")) {
      return response({ error: "A manager must confirm the cash received." }, 403);
    }
    if ((portal === "owner" || managementRole === "OWNER") && (payload.action === "RECORD_STOCK" || payload.action === "REQUEST_RESTOCK" ||
      payload.action === "EDIT_STOCK" || payload.action === "REMOVE_STOCK")) {
      return response({ error: "The Owner portal has view-only access to Car Wash stock." }, 403);
    }
    const workerPurchase = payload.action === "RECORD_STOCK" && payload.type === "PURCHASE" && payload.alertLitres === undefined;
    if (managementOnly && !managerId && !workerPurchase && payload.action !== "REQUEST_RESTOCK") return response({ error: "Owner or manager access is required." }, 403);
    if (!managementOnly && !staffContext) return response({ error: "Open the Car Wash portal to manage wash jobs and payments." }, 403);
    let actorId = managerId;
    let verificationId: string | undefined;
    if (staffContext) {
      if (staffContext.user.staffId === "CWS-01" && staffContext.user.permissions.includes("car-wash.station") && !verificationToken && !deviceId) {
        actorId = staffContext.user.id;
      } else {
        if (!verificationToken || !deviceId) return response({ error: "Open the Car Wash Station to save." }, 403);
        try {
          const actor = await serviceActor(staffContext, { verificationToken, deviceId }, "CAR_WASH");
          actorId = actor.user.id;
          verificationId = actor.verificationId;
        } catch {
          return response({ error: "Staff verification expired or is unavailable. Verify again." }, 403);
        }
      }
    }
    if (!actorId) return response({ error: "Sign in to save changes." }, 403);
    const recordedAt = offline ? new Date(offline.recordedAt) : new Date();
    let offlineRates: Awaited<ReturnType<typeof verifyOfflineWashCatalog>> | undefined;
    if (offline) {
      if (!staffContext || staffContext.user.staffId !== "CWS-01" || actorId !== staffContext.user.id ||
        !["CREATE_JOB", "FINISH_JOB", "PAY_JOB", "SAVE_DEBT", "RECORD_STOCK", "REQUEST_RESTOCK", "SUBMIT_HANDOVER"].includes(payload.action)) {
        return response({ error: "Sign in to the original Car Wash Station to sync this record." }, 403);
      }
      try { offlineRates = await verifyOfflineWashCatalog(offline.grant, actorId, propertyId, recordedAt); }
      catch { return response({ error: "The offline record could not be verified against this station or date." }, 409); }
    }

    const result = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`car-wash:${propertyId}`}))`;
      if (offline) {
        const reset = await latestCarWashQueueReset(tx, propertyId);
        if (reset && recordedAt <= reset.createdAt) throw new OfflineQueueResetError();
      }
      const previous = await tx.auditLog.findFirst({
        where: { propertyId, module: "Car Wash", action: payload.action, userId: actorId,
          after: { path: ["requestId"], equals: requestId } },
        select: { entityId: true },
      });
      if (previous) return { id: previous.entityId };

      if (verificationId && await tx.auditLog.findFirst({
        where: { propertyId, after: { path: ["verificationId"], equals: verificationId } },
        select: { id: true },
      })) throw new WashError("Verify again for a new action.");

      let entityId: string;
      let entityType: string;
      let description: string;
      let before: Prisma.InputJsonObject | undefined;
      let change: Prisma.InputJsonObject | undefined;

      if (payload.action === "SAVE_RATE" || payload.action === "REMOVE_RATE") {
        entityType = "CarWashService";
        const existing = payload.rateId
          ? await tx.carWashService.findFirst({ where: { id: payload.rateId, propertyId } })
          : null;
        if (payload.rateId && !existing) throw new WashError("This vehicle type is unavailable.");
        if (payload.action === "REMOVE_RATE") {
          await tx.carWashService.update({ where: { id: existing!.id }, data: { active: false } });
          entityId = existing!.id;
          description = `Removed vehicle type ${existing!.name}`;
        } else {
          const sameName = await tx.carWashService.findFirst({
            where: { propertyId, name: { equals: payload.name, mode: "insensitive" } },
          });
          if (sameName && sameName.id !== existing?.id && (existing || sameName.active)) {
            throw new WashError("A vehicle type with that name already exists.");
          }
          const data = { name: payload.name, priceMinor: BigInt(payload.priceMinor), active: true };
          const target = existing ?? sameName;
          const record = target
            ? await tx.carWashService.update({ where: { id: target.id }, data })
            : await tx.carWashService.create({ data: { ...data, propertyId } });
          entityId = record.id;
          description = `Saved vehicle rate for ${record.name}`;
        }
      } else if (payload.action === "SUBMIT_HANDOVER" || payload.action === "CONFIRM_HANDOVER") {
        entityType = "CarWashHandover";
        entityId = payload.day;
        const key = { propertyId, day: payload.day };
        const saved = await tx.carWashHandover.findUnique({ where: { propertyId_day: key } });
        if (payload.action === "SUBMIT_HANDOVER") {
          if (payload.day > orderDateKey(new Date().toISOString())) throw new WashError("Choose today or an earlier date.");
          if (saved?.confirmedAt) throw new WashError("This handover has already been confirmed.");
          const totals = await carWashTillTotals(tx, propertyId, payload.day);
          if (totals.cashMinor - totals.tillCostsMinor !== BigInt(payload.expectedMinor)) {
            throw new WashError("The cash total changed. Refresh the register and review the new amount.");
          }
          const snapshot = { ...totals, countedMinor: BigInt(payload.countedMinor), submittedAt: recordedAt };
          await tx.carWashHandover.upsert({ where: { propertyId_day: key }, create: { ...key, ...snapshot }, update: snapshot });
          description = "Submitted Car Wash cash handover.";
          if (saved) before = { countedMinor: Number(saved.countedMinor), expectedMinor: Number(saved.cashMinor - saved.tillCostsMinor) };
          change = { countedMinor: payload.countedMinor, expectedMinor: payload.expectedMinor };
        } else {
          if (!saved || saved.confirmedAt) throw new WashError("There is no unconfirmed handover for this date.");
          const totals = await carWashTillTotals(tx, propertyId, payload.day);
          if (saved.cashMinor !== totals.cashMinor || saved.tillCostsMinor !== totals.tillCostsMinor) {
            throw new WashError("The cash changed after submission. Ask staff to submit the updated handover.");
          }
          await tx.carWashHandover.update({
            where: { propertyId_day: key }, data: { receivedMinor: BigInt(payload.receivedMinor), confirmedAt: new Date() },
          });
          description = "Confirmed Car Wash cash handover.";
          change = { receivedMinor: payload.receivedMinor, expectedMinor: Number(saved.cashMinor - saved.tillCostsMinor) };
        }
      } else if (payload.action === "REQUEST_RESTOCK") {
        entityType = "CarWashSupply";
        entityId = payload.resource;
        description = `Requested restock for ${payload.resource.toLowerCase().replaceAll("_", " ")}`;
      } else if (payload.action === "RECORD_STOCK") {
        entityType = "CarWashStockEntry";
        if (payload.type !== "PURCHASE") {
          throw new WashError("Record a purchase or request a restock.");
        }
        if (!payload.costMinor || payload.litres <= 0) {
          throw new WashError("Enter the litres bought and the total purchase cost.");
        }
        const key = { propertyId, resource: payload.resource };
        const current = await tx.carWashSupply.upsert({
          where: { propertyId_resource: key }, create: key, update: {},
        });
        const quantity = new Prisma.Decimal(payload.litres);
        const balance = current.litres.plus(quantity);
        if (balance.lt(0) || balance.gte(1_000_000_000)) throw new WashError("That quantity would put stock outside its valid range.");
        await tx.carWashSupply.update({
          where: { propertyId_resource: key },
          data: { litres: balance },
        });
        const entry = await tx.carWashStockEntry.create({
          data: {
            ...key, type: payload.type, litres: quantity, balance,
            costMinor: BigInt(payload.costMinor), paidFromTill: payload.paidFromTill ?? false, note: payload.note,
            ...(offline ? { recordedAt } : {}),
          },
        });
        entityId = entry.id;
        description = `Recorded ${payload.type.toLowerCase().replaceAll("_", " ")} for ${payload.resource.toLowerCase().replaceAll("_", " ")}`;
      } else if (payload.action === "EDIT_STOCK" || payload.action === "REMOVE_STOCK") {
        const entry = await tx.carWashStockEntry.findFirst({ where: { id: payload.entryId, propertyId } });
        if (!entry) throw new WashError("This stock entry is unavailable.");
        const editing = payload.action === "EDIT_STOCK";
        if (editing && entry.type !== "COUNT" && payload.litres <= 0) throw new WashError("Enter a positive quantity.");
        if (editing && entry.type === "PURCHASE" && !payload.costMinor) throw new WashError("Enter the purchase cost.");
        if (editing && entry.type === "OIL_CHANGE" && !payload.note) throw new WashError("Enter the equipment serviced.");
        const history = await tx.carWashStockEntry.findMany({
          where: { propertyId, resource: entry.resource }, orderBy: [{ recordedAt: "asc" }, { id: "asc" }],
        });
        const first = history[0];
        let balance = first.type === "PURCHASE" ? first.balance.minus(first.litres)
          : first.type === "OIL_CHANGE" ? first.balance.plus(first.litres) : new Prisma.Decimal(0);
        for (const row of history) {
          const selected = row.id === entry.id;
          if (selected && !editing) continue;
          const quantity = selected && editing ? new Prisma.Decimal(payload.litres) : row.litres;
          balance = row.type === "PURCHASE" ? balance.plus(quantity) : row.type === "OIL_CHANGE" ? balance.minus(quantity) : quantity;
          if (balance.lt(0) || balance.gte(1_000_000_000)) throw new WashError("The correction would make a recorded balance invalid.");
          if (selected && editing) {
            await tx.carWashStockEntry.update({ where: { id: row.id }, data: {
              litres: quantity, balance, note: payload.note ?? null,
              costMinor: row.type === "PURCHASE" ? BigInt(payload.costMinor!) : null,
              ...(payload.paidFromTill === undefined ? {} : { paidFromTill: payload.paidFromTill }),
            } });
          } else if (!balance.eq(row.balance)) {
            await tx.carWashStockEntry.update({ where: { id: row.id }, data: { balance } });
          }
        }
        if (!editing) await tx.carWashStockEntry.delete({ where: { id: entry.id } });
        await tx.carWashSupply.update({ where: { propertyId_resource: { propertyId, resource: entry.resource } }, data: { litres: balance } });
        entityId = entry.id;
        entityType = "CarWashStockEntry";
        description = (editing ? "Edited " : "Deleted ") + entry.type.toLowerCase().replaceAll("_", " ") + " for " + entry.resource.toLowerCase().replaceAll("_", " ");
        before = { resource: entry.resource, type: entry.type, litres: entry.litres.toString(), balance: entry.balance.toString(),
          costMinor: entry.costMinor?.toString() ?? null, paidFromTill: entry.paidFromTill ?? false, note: entry.note, recordedAt: entry.recordedAt.toISOString() };
        change = { reason: payload.reason, ...(editing ? { litres: payload.litres, costMinor: payload.costMinor ?? null, note: payload.note ?? null } : {}), currentBalance: balance.toString() };
      } else if (payload.action === "CREATE_JOB") {
        entityType = "Order";
        const rug = payload.rateId === "rug-washing";
        if (rug && !payload.agreedPriceMinor) throw new WashError("Enter the agreed rug washing price.");
        const cachedRate = offlineRates?.find(item => item.id === payload.rateId);
        const [rate, outlet] = await Promise.all([
          rug ? { name: "Rug Washing", priceMinor: BigInt(payload.agreedPriceMinor!) } : offlineRates
            ? cachedRate && { name: cachedRate.name, priceMinor: BigInt(cachedRate.priceMinor) }
            : tx.carWashService.findFirst({ where: { id: payload.rateId, propertyId, active: true } }),
          tx.outlet.findFirst({ where: { propertyId, type: "HOTEL" }, orderBy: { id: "asc" }, select: { id: true } }),
        ]);
        if (!rate) throw new WashError("Select an active vehicle type.");
        if (!rug && rate.name.trim().toLowerCase() === "rug washing") throw new WashError("Choose Rug Washing and enter the agreed price.");
        if (!outlet) throw new WashError("The Ajaleye hotel outlet is unavailable.");
        const reference = `CW-${randomUUID().slice(0, 8).toUpperCase()}`;
        const record = await tx.order.create({
          data: {
            reference, idempotencyKey: `car-wash:${propertyId}:${requestId}`, staffId: actorId!, outletId: outlet.id,
            serviceType: carWashServiceType, serviceLocation: carWashServiceType, intendedPaymentPoint: carWashServiceType,
            subtotalMinor: rate.priceMinor, totalMinor: rate.priceMinor, status: "OPEN",
            ...(offline ? { createdAt: recordedAt } : {}),
            carWash: { create: { vehicleType: rate.name, vehicleRef: payload.vehicleRef || reference, serviceName: rug ? "Rug Washing" : "Car Wash", ...(offline ? { stageAt: recordedAt } : {}) } },
          },
          select: { id: true },
        });
        entityId = record.id;
        description = `Created car wash job ${reference}`;
      } else {
        entityType = "Order";
        const job = await tx.carWashJob.findFirst({
          where: { orderId: payload.jobId, order: { outlet: { propertyId } } },
          include: { order: { include: { payments: { include: { refunds: true } }, refunds: true, debt: true } } },
        });
        if (!job || ["CANCELLED", "VOIDED", "DRAFT"].includes(job.order.status)) throw new WashError("This job is unavailable.");
        entityId = job.orderId;
        let balance = orderBalance(job.order);
        let hasDebt = !!job.order.debt;
        let stage = job.stage;

        if (payload.action === "ADVANCE_JOB" || payload.action === "FINISH_JOB") {
          const next = payload.action === "FINISH_JOB" ? "COLLECTED" : nextWashStage(job.stage);
          if (job.stage !== payload.expectedStage || !next) throw new WashError("This wash stage has changed. Refresh and try again.");
          await tx.carWashJob.update({ where: { orderId: job.orderId }, data: { stage: next, stageAt: recordedAt } });
          stage = next;
          description = `Moved ${job.order.reference} to ${next.toLowerCase()}`;
        } else if (payload.action === "PAY_JOB") {
          const amountMinor = BigInt(payload.amountMinor);
          if (amountMinor > balance) throw new WashError("The payment exceeds the outstanding balance.");
          const terminalReference = payload.method === "CASH" ? undefined : payload.reference?.toUpperCase();
          if (terminalReference && await tx.payment.findFirst({
            where: { outlet: { propertyId }, terminalReference }, select: { id: true },
          })) throw new WashError("This payment reference has already been recorded.");
          const payment = await tx.payment.create({
            data: {
              orderId: job.orderId, outletId: job.order.outletId, staffId: actorId!,
              idempotencyKey: `car-wash-payment:${propertyId}:${requestId}`,
              reference: `RCP-${randomUUID()}`, method: payload.method, amountMinor, terminalReference,
              status: payload.method === "CASH" ? "RECORDED" : "VERIFIED",
              verifiedAt: payload.method === "CASH" ? null : recordedAt,
              ...(offline ? { createdAt: recordedAt } : {}),
            },
          });
          balance -= amountMinor;
          description = `Recorded receipt ${payment.reference} for ${job.order.reference}`;
        } else {
          if (balance <= 0n) throw new WashError("The job has no unpaid balance.");
          const today = orderDateKey(recordedAt.toISOString());
          if (payload.promisedDate && payload.promisedDate < today) throw new WashError("Choose today or a future promised payment date.");
          const debt = { customerName: payload.name, phone: payload.phone, email: payload.email ?? null, promisedDate: new Date(`${payload.promisedDate ?? today}T00:00:00Z`) };
          await tx.orderDebt.upsert({
            where: { orderId: job.orderId }, create: { ...debt, orderId: job.orderId, ...(offline ? { recordedAt } : {}) },
            update: { customerName: debt.customerName, phone: debt.phone,
              ...(payload.email === undefined ? {} : { email: debt.email }),
              ...(payload.promisedDate ? { promisedDate: debt.promisedDate } : {}) },
          });
          hasDebt = true;
          description = `Recorded the unpaid balance for ${job.order.reference}`;
        }

        if (job.order.status !== "COMPLETED" && washCanClose(stage, balance, hasDebt)) {
          await tx.order.update({ where: { id: job.orderId }, data: { status: "COMPLETED", completedAt: recordedAt } });
        }
      }

      await tx.auditLog.create({ data: {
        propertyId, userId: actorId!, module: "Car Wash", action: payload.action,
        status: "Success", entityType, entityId, description,
        before, after: { ...change, requestId, ...(offline ? { offlineRecordedAt: offline.recordedAt } : {}), ...(staffContext ? { posAccountId: staffContext.user.id } : {}), ...(verificationId ? { verificationId } : {}) },
      } });
      await emitOperationalEvents(tx, operationalAudience(propertyId, entityType, entityId, payload.action, 0, { ownerFinancial: true }));
      return { id: entityId };
    }, { isolationLevel: "Serializable" });

    return response(result);
  } catch (error) {
    return handleError(error);
  }
}
