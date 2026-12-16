import { z } from "zod";

const refundRecord = z.object({
  amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  date: z.iso.date(),
  reason: z.string().min(5).max(500),
});

export function readHallRefund(note: string | null) {
  return refundRecord.parse(JSON.parse(note ?? "null"));
}
