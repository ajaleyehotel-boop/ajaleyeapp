import { NextRequest } from "next/server";
import { portalAuth, portalSessionCookie } from "../../../../../auth";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const url = new URL(request.url);
  const portal = url.searchParams.get("portal");
  if (portal !== "owner" && portal !== "manager" && portal !== "staff" && portal !== "kitchen") {
    return new Response(null, { status: 400, headers });
  }
  url.pathname = "/api/auth/session";
  url.search = "";
  const result = await portalAuth[portal].handlers.GET(new NextRequest(url, { headers: request.headers }));
  const session = await result.json();
  if (session?.accountCheckUnavailable) return new Response(null, { status: 503, headers });
  const response = new Response(null, { status: 204, headers });
  if (session?.remember && session.renewDue && session.user?.id) {
    const { name } = portalSessionCookie(portal);
    for (const cookie of result.headers.getSetCookie()) {
      if (cookie.startsWith(`${name}=`) || cookie.startsWith(`${name}.`)) response.headers.append("Set-Cookie", cookie);
    }
  }
  return response;
}
