import { NextResponse } from "next/server";
import { authorizationStatus, requireActiveAccount } from "@/lib/authorization";

/**
 * Legacy direct-sale creation is intentionally retired. Protected transactions
 * must use the verified staff order and payment services so the responsible
 * employee, shift, terminal and original order attribution are preserved.
 */
export async function POST() {
  try { await requireActiveAccount(); }
  catch (error) { const status = authorizationStatus(error) ?? 403; return NextResponse.json({ error: status === 401 ? "Unauthorized" : "Forbidden" }, { status }); }
  return NextResponse.json({ error: "Use the verified staff transaction workflow." }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
}
