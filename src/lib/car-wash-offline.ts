import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import type { Prisma } from "@prisma/client";

export function latestCarWashQueueReset(db: Prisma.TransactionClient, propertyId: string) {
  return db.auditLog.findFirst({
    where: { propertyId, module: "Car Wash", action: "RESET_OFFLINE_TEST_QUEUE", status: "Success" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { createdAt: true },
  });
}

const ratesSchema = z.array(z.object({ id: z.string(), name: z.string(), priceMinor: z.number().int().safe().positive() }));
export type OfflineWashRates = z.infer<typeof ratesSchema>;
const audience = "ajaleye-car-wash-offline";

function signingKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("Car Wash offline signing is unavailable.");
  return new TextEncoder().encode(secret);
}

export async function signOfflineWashCatalog(stationId: string, propertyId: string, rates: OfflineWashRates) {
  return new SignJWT({ propertyId, rates }).setProtectedHeader({ alg: "HS256" })
    .setAudience(audience).setSubject(stationId).setIssuedAt().sign(signingKey());
}

export async function verifyOfflineWashCatalog(token: string, stationId: string, propertyId: string, recordedAt: Date) {
  const { payload } = await jwtVerify(token, signingKey(), { algorithms: ["HS256"], audience, subject: stationId });
  if (payload.propertyId !== propertyId || typeof payload.iat !== "number" ||
    recordedAt.getTime() < payload.iat * 1000 - 300_000 || recordedAt.getTime() > Date.now() + 300_000) {
    throw new Error("Offline record date or station does not match.");
  }
  return ratesSchema.parse(payload.rates);
}
