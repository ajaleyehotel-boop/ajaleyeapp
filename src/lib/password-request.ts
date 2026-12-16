export const passwordResponseHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
/** Bound anonymous credential requests and reject cross-origin browser submissions. */
export async function readPasswordRequest(request: Request, maxBytes = 4096) {
  const target = new URL(request.url);
  // Next may use an internal hostname for request.url. The browser's Host
  // header retains the public origin, including its port; do not trust a
  // caller-supplied forwarded-host header.
  const publicHost = request.headers.get("host") ?? target.host;
  const protocol = process.env.VERCEL === "1" ? "https:" : target.protocol;
  if (request.headers.get("origin") && request.headers.get("origin") !== `${protocol}//${publicHost}`) throw new Error("BAD_REQUEST");
  if (!request.headers.get("content-type")?.includes("application/json")) throw new Error("BAD_REQUEST");
  const reader = request.body?.getReader();
  if (!reader) throw new Error("BAD_REQUEST");
  let length = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.byteLength;
      if (length > maxBytes) throw new Error("BAD_REQUEST");
      chunks.push(part.value);
    }
  } catch (error) { await reader.cancel().catch(() => undefined); throw error; }
  const body = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder().decode(body));
}
