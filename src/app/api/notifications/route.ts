import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authorizationStatus, requirePermission } from "@/lib/authorization";

const updateSchema = z.object({ id: z.string().min(1).optional(), all: z.boolean().optional(), read: z.boolean().default(true) }).refine((value) => value.id || value.all, "Choose a notification or mark all");
const emptyResponse = () => NextResponse.json({ notifications: [], unreadCount: 0, connected: false });
const neutralTitle:Record<string,string>={APPROVAL:"Operational approval requires attention",LOW_STOCK:"Stock level requires attention",OUT_OF_STOCK:"Stock unavailable",VARIANCE:"Operational difference requires review",SHIFT:"Shift update",ORDER:"Order update"};

function projectNotification(row:{id:string;type:string;entityType:string|null;entityId:string|null;readAt:Date|null;createdAt:Date},owner:boolean){
  return {id:row.id,type:row.type,title:owner?undefined:(neutralTitle[row.type]??"Operational update"),body:owner?undefined:(row.entityId?`Reference ${row.entityId}`:"Review the linked operational record."),entityType:row.entityType,entityId:row.entityId,readAt:row.readAt,createdAt:row.createdAt};
}

export async function GET() {
  try {
    const user = await requirePermission("notifications:read");
    const visibility = { propertyId: user.propertyId, OR: [{ userId: null }, { userId: user.id }] };
    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({ where: visibility, orderBy: { createdAt: "desc" }, take: 15, select: { id: true, type: true, title: true, body: true, entityType: true, entityId: true, readAt: true, createdAt: true } }),
      prisma.notification.count({ where: { ...visibility, readAt: null } }),
    ]);
    const projected=user.role==="OWNER"?notifications:notifications.map(row=>projectNotification(row,false));
    return NextResponse.json({ notifications: projected, unreadCount, connected: true },{headers:{"Cache-Control":"private, no-store"}});
  } catch (error) {
    const status=authorizationStatus(error);if(status)return NextResponse.json({error:status===401?"Unauthorized":"Forbidden"},{status});
    return emptyResponse();
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requirePermission("notifications:update");
    const parsed = updateSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    const { id, all, read } = parsed.data;
    const result = await prisma.notification.updateMany({
      where: { propertyId: user.propertyId, ...(all ? { readAt: read ? null : { not: null } } : { id }), OR: [{ userId: null }, { userId: user.id }] },
      data: { readAt: read ? new Date() : null },
    });
    return NextResponse.json({ updated: result.count });
  } catch (error) {
    const status=authorizationStatus(error);if(status)return NextResponse.json({error:status===401?"Unauthorized":"Forbidden"},{status});
    return NextResponse.json({ error: "Notifications are unavailable until the database is connected." }, { status: 503 });
  }
}
