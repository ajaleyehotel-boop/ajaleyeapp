import { randomUUID } from "node:crypto";
import { z } from "zod";
import { authorizationStatus, requireManagerOperationalAccess, requireOwnerFinancialAccess } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";

const input = z.object({
  portal: z.enum(["owner", "manager"]),
  roomId: z.string().min(1).max(60),
  currentToken: z.string().startsWith("qr-").length(39).nullable(),
});

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Check the room details and try again." }, 400);
  const { portal, roomId, currentToken } = parsed.data;
  try {
    const account = portal === "owner" ? await requireOwnerFinancialAccess() : await requireManagerOperationalAccess("manager");
    const token = `qr-${randomUUID()}`;
    const replaced = await prisma.$transaction(async tx => {
      const room = await tx.room.updateMany({
        where: {
          id: roomId, roomServiceQrToken: currentToken,
          outlet: { propertyId: account.propertyId, type: "HOTEL" },
        },
        data: { roomServiceQrToken: token },
      });
      if (!room.count) return false;
      await tx.auditLog.create({
        data: {
          propertyId: account.propertyId, userId: account.id, module: "Room Service",
          entityType: "Room", entityId: roomId, action: "ROOM_QR_REPLACED", status: "Success",
          description: "Replaced the room service QR code",
        },
      });
      return true;
    });
    return replaced ? json({ token }) : json({ error: "This code changed or the room is unavailable. Refresh the page and try again." }, 409);
  } catch (error) {
    const status = authorizationStatus(error);
    return json({ error: status ? "Sign in as an owner or manager to manage room QR codes." : "Couldn’t replace the code. Try again." }, status ?? 503);
  }
}
