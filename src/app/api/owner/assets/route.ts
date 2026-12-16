import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { authorizationStatus, requireOwnerFinancialAccess } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";
import { assetConditions, assetLocationLabel } from "@/lib/asset-register";

const location = z.string().trim().min(1).max(120).transform(assetLocationLabel);
const quantity = z.number().int().min(0).max(1_000_000);
const condition = z.enum(assetConditions);
const requestId = z.uuid();
const source = z.object({ requestId, entryId: z.string().min(1), version: z.number().int().nonnegative(),
  notes: z.string().trim().max(500).optional(), expectedNotes: z.string().max(500).nullable().optional(),
});
const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("ADD"), requestId, name: z.string().trim().min(1).max(120),
    category: z.string().trim().max(80), unit: z.string().trim().min(1).max(40),
    tag: z.string().trim().max(80), notes: z.string().trim().max(500),
    location, condition, quantity: quantity.min(1),
  }),
  source.extend({ action: z.literal("DELETE"), reason: z.string().trim().min(3).max(500) }),
  source.extend({ action: z.literal("COUNT"), quantity, reason: z.string().trim().min(3).max(500) }),
  source.extend({
    action: z.literal("MOVE"), quantity: quantity.min(1), location, condition,
    reason: z.string().trim().min(3).max(500),
  }),
]);

class AssetInputError extends Error {}

export async function GET(request: Request) {
  try {
    const owner = await requireOwnerFinancialAccess();
    const assetId = new URL(request.url).searchParams.get("assetId");
    if (!assetId) return NextResponse.json({ error: "Choose an asset." }, { status: 400 });
    const history = await prisma.assetMovement.findMany({
      where: { assetId, asset: { propertyId: owner.propertyId } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return NextResponse.json(history, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFinancialAccess();
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Check the asset details and quantity." }, { status: 400 });
    const input = parsed.data;

    await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`asset-register:${owner.propertyId}`}))`;
      const prior = await tx.assetMovement.findFirst({ where: { id: input.requestId, asset: { propertyId: owner.propertyId } } });
      if (prior) return;

      const movement = { id: input.requestId, actorId: owner.id, actorName: owner.name, kind: input.action };
      if (input.action === "ADD") {
        if (input.tag && input.quantity !== 1) throw new AssetInputError("A tagged asset must have a count of one.");
        await tx.propertyAsset.create({
          data: {
            propertyId: owner.propertyId, name: input.name, unit: input.unit,
            category: input.category || null, tag: input.tag.toUpperCase() || null, notes: input.notes || null,
            balances: { create: { location: input.location, condition: input.condition, quantity: input.quantity } },
            movements: { create: {
              ...movement, toLocation: input.location, toCondition: input.condition,
              quantity: input.quantity, beforeCount: 0, afterCount: input.quantity,
            } },
          },
        });
        return;
      }

      const entry = await tx.assetBalance.findFirst({
        where: { id: input.entryId, asset: { propertyId: owner.propertyId } },
        include: { asset: { select: { tag: true, notes: true, archivedAt: true } } },
      });
      if (!entry || entry.version !== input.version) throw new AssetInputError("The asset count changed. Refresh the register and try again.");
      if (entry.asset.archivedAt) throw new AssetInputError("This asset has already been deleted.");
      if (input.action === "DELETE") {
        await tx.propertyAsset.update({ where: { id: entry.assetId }, data: { archivedAt: new Date() } });
        await tx.assetMovement.create({ data: {
          ...movement, assetId: entry.assetId, toLocation: entry.location, toCondition: entry.condition,
          quantity: 0, reason: input.reason,
        } });
        return;
      }
      const notesChanged = input.notes !== undefined && (input.notes || null) !== entry.asset.notes;
      if (notesChanged) {
        if (input.expectedNotes !== entry.asset.notes) throw new AssetInputError("The asset notes changed. Refresh the register and try again.");
        await tx.propertyAsset.update({
          where: { id: entry.assetId }, data: { notes: input.notes || null },
        });
      }
      if (input.action === "COUNT") {
        if (entry.asset.tag) {
          const other = await tx.assetBalance.aggregate({
            where: { assetId: entry.assetId, id: { not: entry.id } }, _sum: { quantity: true },
          });
          if (input.quantity + (other._sum.quantity ?? 0) > 1) throw new AssetInputError("A tagged asset can only be counted once. Use Transfer to move it.");
        }
        if (entry.quantity === input.quantity && !notesChanged) throw new AssetInputError("Change the count or notes.");
        await tx.assetBalance.update({
          where: { id: entry.id }, data: { quantity: input.quantity, version: { increment: 1 } },
        });
        await tx.assetMovement.create({ data: {
          ...movement, kind: entry.quantity === input.quantity ? "NOTES" : movement.kind, assetId: entry.assetId, toLocation: entry.location, toCondition: entry.condition,
          beforeCount: entry.quantity, afterCount: input.quantity, quantity: input.quantity - entry.quantity, reason: input.reason,
        } });
        return;
      }

      if (input.quantity > entry.quantity) throw new AssetInputError("The quantity exceeds the count at this location.");
      if (assetLocationLabel(entry.location).toLowerCase() === input.location.toLowerCase() &&
          entry.condition === input.condition) throw new AssetInputError("Choose a different location or condition.");
      const destination = await tx.assetBalance.findFirst({
        where: { assetId: entry.assetId, location: { equals: input.location, mode: "insensitive" }, condition: input.condition },
      });

      if (input.quantity + (destination?.quantity ?? 0) > 1_000_000) throw new AssetInputError("The destination count exceeds the allowed maximum.");
      const remaining = entry.quantity - input.quantity;
      await tx.assetBalance.update({
        where: { id: entry.id }, data: { quantity: remaining, version: { increment: 1 } },
      });
      if (destination) {
        await tx.assetBalance.update({
          where: { id: destination.id }, data: { quantity: { increment: input.quantity }, version: { increment: 1 } },
        });
      } else {
        await tx.assetBalance.create({
          data: { assetId: entry.assetId, location: input.location, condition: input.condition, quantity: input.quantity },
        });
      }
      await tx.assetMovement.create({ data: {
        ...movement, assetId: entry.assetId, fromLocation: entry.location, fromCondition: entry.condition,
        toLocation: destination?.location ?? input.location, toCondition: input.condition, quantity: input.quantity,
        beforeCount: entry.quantity, afterCount: remaining, reason: input.reason,
      } });
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

function failure(error: unknown) {
  const status = authorizationStatus(error);
  if (status) return NextResponse.json({ error: "Owner access is required." }, { status });
  if (error instanceof AssetInputError) return NextResponse.json({ error: error.message }, { status: 400 });
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return NextResponse.json({ error: "That asset tag is already registered, or this change was already submitted." }, { status: 409 });
  }
  return NextResponse.json({ error: "The asset register is unavailable. Try again." }, { status: 503 });
}
