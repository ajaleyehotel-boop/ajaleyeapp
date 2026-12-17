export const profileActivityFilters = ["All activity", "Orders", "Payments", "Service confirmations", "Other activity"] as const;

export type ProfileActivityRow = {
  id: string; entityId: string | null; action: string; text: string; at: string;
  category: typeof profileActivityFilters[number]; reference: string | null;
  receipt: string | null; result: string; activity: string;
};

export function profileActivityRow(event: {
  id: string; entityId: string | null; entityType: string | null; action: string;
  description: string; status: string; createdAt: Date; after: unknown;
}, orderReference?: string): ProfileActivityRow {
  const { action, description } = event;
  const after = event.after as { receipt?: { reference?: unknown }; paymentReference?: unknown } | null;
  const receipt = after?.receipt?.reference ?? after?.paymentReference;
  const service = /^(?:SERVE|MARK_SERVED|DRINK_READY|ACCEPT_DRINKS|KITCHEN_STAGE|RECORD_PRODUCTION)$/.test(action);
  const payment = /(?:PAYMENT|REFUND)|^PAY$/.test(action) && !action.includes("MARK_UNPAID");
  const order = event.entityType === "Order" || event.entityType === "OrderException";
  const category = service ? "Service confirmations" : payment ? "Payments" : order ? "Orders" : "Other activity";
  const paymentMethod = description.match(/^(Cash|Bank Transfer|POS Card) receipt\b/i)?.[1].toLowerCase();
  const activity = action === "SERVE" || action === "MARK_SERVED" ? "Confirmed order served"
    : action === "DRINK_READY" ? "Confirmed drinks served"
    : action === "CREATE_ORDER" ? (/\bROOM\b/i.test(description) ? "Created room order" : "Created order")
    : action === "ROOM_CASH_PAYMENT" ? "Recorded room-service cash payment"
    : paymentMethod ? `Recorded ${paymentMethod} payment`
    : description === action ? action.toLowerCase().replaceAll("_", " ").replace(/^./, char => char.toUpperCase()) : description;
  const result = event.status !== "Success" ? event.status : service ? "Confirmed"
    : action === "CREATE_ORDER" ? "Created" : payment ? "Recorded" : "Success";

  return {
    id: event.id, entityId: event.entityId, action, text: description, at: event.createdAt.toISOString(),
    category, activity, result,
    reference: orderReference ?? description.match(/\b(?:ORD|RES|LOD|LND|EVT|VAR)-[A-Z0-9]+(?:-[A-Z0-9]+)*\b/i)?.[0] ?? null,
    receipt: typeof receipt === "string" ? receipt : description.match(/\bRCP-[A-Z0-9]+(?:-[A-Z0-9]+)*\b/i)?.[0] ?? null,
  };
}
