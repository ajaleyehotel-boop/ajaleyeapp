import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "../../auth";
import { prisma } from "@/lib/prisma";

export type KitchenContext = {
  station: {
    id: string;
    name: string;
    staffId: string;
    propertyId: string;
    permissions: string[];
  };
  outlet: {
    id: string;
    name: string;
  };
};

export const getKitchenContext = cache(async (): Promise<KitchenContext | null> => {
  const session = await auth("kitchen");
  if((session as {accountCheckUnavailable?:boolean}|null)?.accountCheckUnavailable)throw Error("ACCOUNT_CHECK_UNAVAILABLE");
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId || userId === "local-owner") return null;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      staffId: true,
      propertyId: true,
      role: true,
      active: true,
      permissions: true,
      outlets: {
        where: { outlet: { type: "RESTAURANT" } },
        select: { outlet: { select: { id: true, name: true, type: true, propertyId: true } } },
        take: 2,
      },
    },
  });
  const outlet = user?.outlets[0]?.outlet;
  if (!user?.active || user.role !== "STAFF" || user.staffId !== "KIT-01" || !user.permissions.includes("kitchen.station") || user.permissions.includes("pos.login") || user.outlets.length !== 1 || !outlet || outlet.type !== "RESTAURANT" || outlet.propertyId !== user.propertyId) return null;
  return {
    station: { id: user.id, name: user.name, staffId: user.staffId, propertyId: user.propertyId, permissions: user.permissions },
    outlet: { id: outlet.id, name: outlet.name },
  };
});

export async function requireKitchenContext() {
  const context = await getKitchenContext();
  if (!context) redirect("/kitchen/login");
  return context;
}
