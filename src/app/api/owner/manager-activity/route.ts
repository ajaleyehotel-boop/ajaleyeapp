import { authorizationStatus, requireOwnerFinancialAccess } from "@/lib/authorization";
import { managerChanges, actorLabel } from "@/lib/manager-activity";
import { prisma } from "@/lib/prisma";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(){
  try {
    const { propertyId } = await requireOwnerFinancialAccess();
    const changes = await prisma.auditLog.findMany({
      where:{ propertyId, ...managerChanges },
      select:{ id:true, actorName:true, actorRole:true, user:{select:{name:true,role:true}},
        module:true, description:true, createdAt:true },
      orderBy:[{createdAt:"desc"},{id:"desc"}], take:5,
    });
    return Response.json({ changes:changes.map(change=>({
      id:change.id, module:change.module, description:change.description, at:change.createdAt.toISOString(),
      actor:actorLabel(change.actorName??change.user?.name??null,change.actorRole??change.user?.role??null),
    })) },{headers});
  } catch(error) {
    return Response.json({error:"Manager activity is unavailable."},{headers,status:authorizationStatus(error)??503});
  }
}
