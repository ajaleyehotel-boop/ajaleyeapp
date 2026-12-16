WITH received AS (
  SELECT p."orderId",
         SUM(p."amountMinor" - COALESCE(refunds.total, 0)) AS amount,
         MAX(COALESCE(p."verifiedAt", p."createdAt")) AS payment_time
  FROM "Payment" p
  LEFT JOIN LATERAL (
    SELECT SUM(r."amountMinor") AS total FROM "Refund" r WHERE r."paymentId" = p.id
  ) refunds ON TRUE
  WHERE (p.method = 'CASH' AND p.status IN ('RECORDED', 'VERIFIED', 'SETTLED'))
     OR (p.method NOT IN ('CASH', 'ROOM_CHARGE', 'COMPLIMENTARY') AND p.status IN ('VERIFIED', 'SETTLED'))
  GROUP BY p."orderId"
)
UPDATE "Order" o
SET status = 'COMPLETED', "completedAt" = GREATEST(received.payment_time, served.served_at), "updatedAt" = CURRENT_TIMESTAMP
FROM received
JOIN (
  SELECT "entityId" AS order_id, MIN("createdAt") AS served_at
  FROM "AuditLog"
  WHERE "entityType" = 'Order' AND action = 'MARK_SERVED'
  GROUP BY "entityId"
) served ON served.order_id = received."orderId"
WHERE o.id = received."orderId"
  AND o.status IN ('OPEN', 'SENT_TO_KITCHEN', 'READY')
  AND received.amount > 0
  AND received.amount >= o."totalMinor" - COALESCE((
    SELECT SUM(r."amountMinor") FROM "Refund" r WHERE r."orderId" = o.id
  ), 0);
