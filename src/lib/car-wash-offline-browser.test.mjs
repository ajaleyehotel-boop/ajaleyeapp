import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";
import { expect, it, vi } from "vitest";

const html = readFileSync(new URL("../../public/car-wash/offline.html", import.meta.url), "utf8");
const script = readFileSync(new URL("../../public/car-wash/offline.js", import.meta.url), "utf8");
const worker = readFileSync(new URL("../../public/car-wash/offline-sw.js", import.meta.url), "utf8");
const storageKey = "ajaleye.car-wash.device.v1";
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Lagos", dateStyle: "short" }).format(new Date());
const snapshot = {
  stationId: "station", propertyId: "property", grant: "signed-catalog",
  rates: [{ id: "truck", name: "Truck", priceMinor: 500000 }], jobs: [], purchases: [],
  handover: { day: today, cashMinor: 0, nonCashMinor: 0, tillCostsMinor: 0, submitted: null },
};

function openRegister(connection, posted, saved, credentials) {
  const { window } = new JSDOM(html, { url: "https://hotel.test/car-wash/offline.html", runScripts: "outside-only" });
  Object.defineProperty(window, "crypto", { value: webcrypto });
  Object.defineProperty(window.navigator, "onLine", { get: () => connection.online });
  Object.defineProperty(window.navigator, "locks", { value: { request: async (_, __, action) => action({}) } });
  Object.defineProperty(window.navigator, "serviceWorker", { value: { register: async () => ({}) } });
  if (credentials) {
    window.PublicKeyCredential = class {};
    Object.defineProperty(window.navigator, "credentials", { value: credentials });
  }
  Object.assign(window, { TextEncoder, TextDecoder, structuredClone, AbortSignal });
  window.fetch = async (url, init) => {
    if (!connection.online) throw new Error("Offline");
    if (url === "/api/car-wash/offline") return Response.json(connection.snapshot ?? snapshot);
    posted.push(JSON.parse(init.body));
    return Response.json({ id: "server-order" });
  };
  if (saved) window.localStorage.setItem(storageKey, saved);
  window.eval(script);
  const get = id => window.document.getElementById(id);
  return {
    window, get,
    submit: id => get(id).dispatchEvent(new window.Event("submit", { cancelable: true })),
    unlock: password => {
      get("unlock").elements.passphrase.value = password;
      get("unlock").dispatchEvent(new window.Event("submit", { cancelable: true }));
    },
  };
}

it("reopens an encrypted register offline and syncs its original entries in dependency order", async () => {
  const connection = { online: true };
  const posted = [];
  const password = "1234";
  let register = openRegister(connection, posted);
  try {
    register.unlock(password);
    await vi.waitFor(() => expect(register.get("register").hidden).toBe(false));
    expect(register.get("previous-page").disabled).toBe(true);
    register.get("next-page").click();
    expect(register.get("supplies").hidden).toBe(false);
    register.get("next-page").click();
    expect(register.get("handover").hidden).toBe(false);
    expect(register.get("next-page").disabled).toBe(true);
    register.get("previous-page").click();
    expect(register.get("supplies").hidden).toBe(false);
    await vi.waitFor(() => expect(register.get("sync").disabled).toBe(false));
    const saved = register.window.localStorage.getItem(storageKey);
    expect(saved).not.toContain("signed-catalog");
    register.window.close();

    connection.online = false;
    register = openRegister(connection, posted, saved);
    register.unlock(password);
    await vi.waitFor(() => expect(register.get("register").hidden).toBe(false));
    register.submit("wash-form");
    await vi.waitFor(() => expect(register.get("wash-rows").textContent).toContain("Truck"));
    const select = register.get("wash-rows").querySelector("select");
    select.value = "CASH";
    select.dispatchEvent(new register.window.Event("change"));
    register.get("payment-form").elements.confirmed.checked = true;
    register.submit("payment-form");
    await vi.waitFor(() => expect(register.get("payment-form").hidden).toBe(true));

    const purchase = register.get("purchase-form");
    purchase.elements.litres.value = "2";
    purchase.elements.cost.value = "1000";
    purchase.elements.till.value = "yes";
    register.submit("purchase-form");
    await vi.waitFor(() => expect(register.get("handover-rows").textContent).toContain("₦4,000"));
    register.get("handover-form").elements.cash.value = "4000";
    register.submit("handover-form");
    await vi.waitFor(() => expect(register.get("connection").textContent).toContain("4 to sync"));
    expect(posted).toHaveLength(0);

    connection.online = true;
    register.window.dispatchEvent(new register.window.Event("online"));
    await vi.waitFor(() => expect(register.get("notice").textContent).toBe("All entries synced."));
    await vi.waitFor(() => expect(register.get("sync").disabled).toBe(false));
    expect(posted.map(item => item.payload.action)).toEqual(["CREATE_JOB", "PAY_JOB", "RECORD_STOCK", "SUBMIT_HANDOVER"]);
    expect(posted[1].payload.jobId).toBe("server-order");
    expect(posted[3].payload).toMatchObject({ expectedMinor: 400000, countedMinor: 400000 });
    expect(posted.every(item => item.offline.grant === "signed-catalog" && !!Date.parse(item.offline.recordedAt))).toBe(true);
  } finally { register.window.close(); }
});

it("clears pre-reset test entries on reconnect and preserves the device unlock and newer entries", async () => {
  const connection = { online: true };
  const posted = [];
  let register = openRegister(connection, posted);
  try {
    register.unlock("1234");
    await vi.waitFor(() => expect(register.get("register").hidden).toBe(false));
    await vi.waitFor(() => expect(register.get("sync").disabled).toBe(false));
    connection.online = false;
    register.submit("wash-form");
    await vi.waitFor(() => expect(register.get("connection").textContent).toContain("1 to sync"));
    const resetAt = new Date().toISOString();
    await new Promise(resolve => setTimeout(resolve, 10));
    register.submit("wash-form");
    await vi.waitFor(() => expect(register.get("connection").textContent).toContain("2 to sync"));
    connection.snapshot = { ...snapshot, resetAt };
    connection.online = true;
    register.window.dispatchEvent(new register.window.Event("online"));
    await vi.waitFor(() => expect(register.get("notice").textContent).toContain("Old test entries cleared"));
    await vi.waitFor(() => expect(register.get("sync").disabled).toBe(false));
    expect(posted.map(item => item.payload.action)).toEqual(["CREATE_JOB"]);
    expect(posted[0].offline.recordedAt > resetAt).toBe(true);
    const saved = register.window.localStorage.getItem(storageKey);
    register.window.close();
    connection.online = false;
    register = openRegister(connection, posted, saved);
    register.unlock("1234");
    await vi.waitFor(() => expect(register.get("register").hidden).toBe(false));
    expect(register.get("connection").textContent).not.toContain("to sync");
  } finally { register.window.close(); }
});

it("switches an existing offline register to verified phone unlock and keeps its unsynced rows", async () => {
  const connection = { online: true };
  const posted = [];
  const credentialId = Uint8Array.of(1, 2, 3);
  let enrolledSalt;
  const result = () => ({
    rawId: credentialId.buffer,
    authenticatorAttachment: "platform",
    getClientExtensionResults: () => ({ prf: { enabled: true, results: { first: new Uint8Array(32).fill(37).buffer } } }),
  });
  const credentials = {
    create: vi.fn(async ({ publicKey }) => {
      expect(publicKey.authenticatorSelection).toMatchObject({ authenticatorAttachment: "platform", userVerification: "required" });
      enrolledSalt = [...publicKey.extensions.prf.eval.first];
      return result();
    }),
    get: vi.fn(async ({ publicKey }) => {
      expect(publicKey.userVerification).toBe("required");
      expect([...publicKey.extensions.prf.eval.first]).toEqual(enrolledSalt);
      expect([...publicKey.allowCredentials[0].id]).toEqual([...credentialId]);
      return result();
    }),
  };
  let register = openRegister(connection, posted, undefined, credentials);
  try {
    register.unlock("device password");
    await vi.waitFor(() => expect(register.get("register").hidden).toBe(false));
    await vi.waitFor(() => expect(register.get("switch-unlock").disabled).toBe(false));
    connection.online = false;
    register.submit("wash-form");
    await vi.waitFor(() => expect(register.get("connection").textContent).toContain("1 to sync"));
    register.get("switch-unlock").click();
    await vi.waitFor(() => expect(register.get("notice").textContent).toContain("Phone unlock is ready"));
    const saved = register.window.localStorage.getItem(storageKey);
    expect(JSON.parse(saved).credentialId).toBe("AQID");
    expect(saved).not.toContain("Truck");
    register.window.close();

    register = openRegister(connection, posted, saved, credentials);
    expect(register.get("unlock").hidden).toBe(true);
    register.get("platform-unlock").click();
    await vi.waitFor(() => expect(register.get("register").hidden).toBe(false));
    expect(register.get("wash-rows").textContent).toContain("Truck");
    expect(register.get("connection").textContent).toContain("1 to sync");
    expect(credentials.get).toHaveBeenCalledOnce();
    expect(posted).toHaveLength(0);
  } finally { register.window.close(); }
});

it("opens the cached unlock screen when offline and leaves API responses outside the worker cache", async () => {
  const handlers = {};
  const shell = new Response(html);
  runInNewContext(worker, {
    self: { location: { origin: "https://hotel.test" }, addEventListener: (name, handler) => { handlers[name] = handler; } },
    caches: { match: async path => path === "/car-wash/offline.html" ? shell : undefined },
    fetch: async () => { throw Error("Offline"); }, Response, URL,
  });
  const respondWith = vi.fn();
  handlers.fetch({ request: { method: "GET", mode: "navigate", url: "https://hotel.test/car-wash" }, respondWith });
  expect(await respondWith.mock.calls[0][0]).toBe(shell);
  respondWith.mockClear();
  handlers.fetch({ request: { method: "GET", mode: "cors", url: "https://hotel.test/api/car-wash/offline" }, respondWith });
  expect(respondWith).not.toHaveBeenCalled();
});
