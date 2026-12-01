import "server-only";

const allowedMetadataKeys = new Set([
  "reference", "status", "serviceLocation", "destination", "stage", "quantity", "prepared", "rejected",
  "extra", "remake", "waste", "shiftId", "terminal", "posTerminal", "deviceId", "outlet", "roomNumber",
  "hallId", "dueDate", "reason", "condition", "previousStatus", "nextStatus",
]);

export function operationalActionLabel(action: string) {
  return action.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase());
}

/** Legacy free text is never projected because it may contain amounts, contacts, or secrets. */
export function safeOperationalSummary(event: { action: string; entityType?: string | null; entityId?: string | null; module?: string | null }) {
  const subject = event.entityType?.trim() || event.module?.trim() || "Operational record";
  const reference = event.entityId?.trim();
  return `${operationalActionLabel(event.action)} · ${subject}${reference ? ` ${reference}` : ""}`;
}

export function safeOperationalMetadata(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (!allowedMetadataKeys.has(key)) continue;
    if (["string", "number", "boolean"].includes(typeof item) || item === null) result[key] = item;
  }
  return Object.keys(result).length ? result : null;
}

export function maskContact(value: string | null | undefined) {
  if (!value) return null;
  const compact = value.replace(/\s+/g, "");
  if (compact.length <= 4) return "••••";
  return `${compact.slice(0, Math.min(4, compact.length - 4))}${"•".repeat(Math.min(6, compact.length - 4))}${compact.slice(-2)}`;
}
