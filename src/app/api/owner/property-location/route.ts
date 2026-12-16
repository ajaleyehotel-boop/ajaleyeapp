import { z } from "zod";
import { authorizationStatus, requireOwnerFinancialAccess } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";

const locationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  locationAccuracyMetres: z.number().nonnegative().nullable(),
});
const select = { latitude: true, longitude: true, locationAccuracyMetres: true } as const;
const headers = { "Cache-Control": "no-store" };

function locationError(error: unknown) {
  const status = authorizationStatus(error) ?? 503;
  const message = status === 503 ? "Hotel location is unavailable. Try again." : "Owner access is required.";
  return Response.json({ error: message }, { status, headers });
}

export async function GET() {
  try {
    const owner = await requireOwnerFinancialAccess();
    const location = await prisma.property.findUniqueOrThrow({ where: { id: owner.propertyId }, select });
    return Response.json(location, { headers });
  } catch (error) {
    return locationError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const owner = await requireOwnerFinancialAccess();
    const parsed = locationSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return Response.json({ error: "Capture a valid location before saving." }, { status: 400, headers });
    }

    const location = await prisma.property.update({
      where: { id: owner.propertyId },
      data: parsed.data,
      select,
    });
    return Response.json(location, { headers });
  } catch (error) {
    return locationError(error);
  }
}
