import { authorizationStatus, requireManagerOperationalAccess, requireOwnerFinancialAccess } from "@/lib/authorization";
import { loadLodgerRegister, lodgerRegisterCsv, printableLodgerRegister } from "@/lib/lodger-register";
import { orderDateKey } from "@/lib/staff-order-view";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const value = (key: string) => query.get(key) || undefined;
  try {
    const account = value("portal") === "manager"
      ? await requireManagerOperationalAccess("manager")
      : await requireOwnerFinancialAccess();
    const sheets = await loadLodgerRegister(account.propertyId, {
      period: value("period"), date: value("date"), from: value("from"), to: value("to"), year: value("year"),
      status: value("status"), roomType: value("roomType"), q: value("q")?.slice(0, 120),
    });
    if (value("format") === "print") {
      return new Response(printableLodgerRegister(sheets), { headers: {
        ...headers, "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      } });
    }
    const filename = `ajaleye-lodger-register-${orderDateKey(new Date().toISOString())}.csv`;
    return new Response(lodgerRegisterCsv(sheets), { headers: {
      ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`,
    } });
  } catch (error) {
    return Response.json({ error: "Could not export the lodger register." }, { status: authorizationStatus(error) ?? 500, headers });
  }
}
