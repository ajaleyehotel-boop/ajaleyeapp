import { carWashAccess } from "@/lib/car-wash-access";
import { authorizationStatus } from "@/lib/authorization";
import { getCarWashData } from "@/lib/car-wash-data";
import { latestCarWashQueueReset, signOfflineWashCatalog } from "@/lib/car-wash-offline";
import { prisma } from "@/lib/prisma";

const headers = { "Cache-Control": "private, no-store" };

export async function GET() {
  try {
    const { propertyId, staffContext } = await carWashAccess("staff");
    const station = staffContext?.user;
    if (station?.staffId !== "CWS-01" || !station.permissions.includes("car-wash.station")) {
      return Response.json({ error: "Sign in to the Car Wash Station to set up this device." }, { status: 403, headers });
    }
    const [data, reset] = await Promise.all([
      getCarWashData(propertyId, false, "today"),
      latestCarWashQueueReset(prisma, propertyId),
    ]);
    const rates = data.services.filter(rate => rate.active);
    const grant = await signOfflineWashCatalog(station.id, propertyId, rates);
    return Response.json({
      grant, stationId: station.id, propertyId, rates, jobs: data.jobs, purchases: data.stockHistory, handover: data.handover,
      resetAt: reset?.createdAt.toISOString() ?? null,
    }, { headers });
  } catch (error) {
    return Response.json({ error: "Could not connect to the Car Wash Station." }, { status: authorizationStatus(error) ?? 503, headers });
  }
}
