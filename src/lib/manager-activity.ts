import type { Prisma } from "@prisma/client";

export const managerChanges = {
  OR: [{ actorRole: "MANAGER" }, { actorRole: null, user: { is: { role: "MANAGER" } } }],
  AND: [{ OR: [{ entityId: { not: null } }, { action: "RENAME_MENU_CATEGORY" }] }],
  status: { equals: "success", mode: "insensitive" },
  NOT: { module: { in: ["Authentication", "Security"], mode: "insensitive" } },
} satisfies Prisma.AuditLogWhereInput;

export function actorLabel(name: string | null, role: string | null){
  if (!name) return "Actor not recorded";
  if (role === "MANAGER") return `Modified by Manager · ${name}`;
  return name;
}
