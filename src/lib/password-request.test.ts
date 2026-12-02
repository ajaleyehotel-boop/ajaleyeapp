import { describe, expect, it } from "vitest";
import { readPasswordRequest } from "@/lib/password-request";
describe("anonymous password request boundary", () => {
  const request = (body: string, origin = "https://hotel.example") => new Request("https://hotel.example/api/account-password/change", { method: "POST", headers: { "Content-Type": "application/json", origin }, body });
  it("accepts same-origin JSON", async () => { expect(await readPasswordRequest(request('{"a":1}'))).toEqual({ a: 1 }); });
  it("rejects cross-origin browser submissions", async () => { await expect(readPasswordRequest(request('{}', 'https://evil.example'))).rejects.toThrow(); });
  it("rejects oversized credential payloads", async () => { await expect(readPasswordRequest(request('x'.repeat(4097)))).rejects.toThrow(); });
  it("accepts the public browser Host when Next uses an internal request URL", async () => {
    const proxied = new Request("https://internal.invalid/api/account-password/change", { method: "POST", headers: { "Content-Type": "application/json", host: "hotel.example", origin: "https://hotel.example" }, body: '{}' });
    expect(await readPasswordRequest(proxied)).toEqual({});
  });
});
