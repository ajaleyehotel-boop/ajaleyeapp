// Read-only browser smoke test for the disposable development-test-week database.
// The application must already be running with DATABASE_URL set to the same
// AJAL_TEST_WEEK_DATABASE_URL. This script refuses remote hosts and databases.
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("../.tmp/browser-tools/node_modules/playwright");
const root = resolve(import.meta.dirname, "..");
const runId = process.env.AJAL_DEMO_E2E_RUN_ID ?? "";
const baseUrl = new URL(process.env.AJAL_DEMO_E2E_BASE_URL ?? "http://127.0.0.1:3000");
const disposableUrl = process.env.AJAL_TEST_WEEK_DATABASE_URL ?? "";
const applicationUrl = process.env.DATABASE_URL ?? "";

function refuse(message) { throw new Error(`Demo E2E refused: ${message}`); }
if (!/^AJAL_TEST_WEEK_[A-Z0-9_-]+$/.test(runId)) refuse("set a valid AJAL_DEMO_E2E_RUN_ID.");
if (!["127.0.0.1", "localhost"].includes(baseUrl.hostname) || baseUrl.protocol !== "http:") refuse("the app URL must be loopback HTTP.");
if (!disposableUrl || !applicationUrl || disposableUrl !== applicationUrl) refuse("DATABASE_URL must exactly equal AJAL_TEST_WEEK_DATABASE_URL.");
const parsedDatabase = new URL(disposableUrl);
if (!["127.0.0.1", "localhost"].includes(parsedDatabase.hostname) || !parsedDatabase.pathname.slice(1).startsWith("ajaleye_test_week_")) refuse("the database must be a loopback ajaleye_test_week_* database.");

const artifactDir = resolve(root, ".tmp", "development-test-weeks");
const accessPath = resolve(artifactDir, `${runId}-local-access.txt`);
if (!accessPath.startsWith(`${artifactDir}\\`) && accessPath !== artifactDir) refuse("the access file escaped the restricted artifact directory.");
const accessText = await readFile(accessPath, "utf8").catch(() => refuse(`missing restricted access file for ${runId}.`));
const lineValue = (...labels) => {
  for (const label of labels) {
    const match = accessText.match(new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\s*(.+)$`, "mi"));
    if (match?.[1]?.trim()) return match[1].trim();
  }
  return "";
};
const commonPassword = process.env.AJAL_DEMO_E2E_PASSWORD ?? lineValue("Local password (all fictional test accounts)");
const kitchenPassword = process.env.AJAL_DEMO_E2E_KITCHEN_PASSWORD ?? (lineValue("Kitchen Station password") || commonPassword);
const credentials = {
  owner: lineValue("Fictional Owner"),
  manager: lineValue("Fictional Operations Manager"),
  receptionPos: lineValue("Reception POS Centre") || "RCP-01",
  kitchenStation: lineValue("Kitchen Station") || "KIT-01",
};
if (!commonPassword || commonPassword.length < 12 || !kitchenPassword || kitchenPassword.length < 12) refuse("the restricted access file is missing strong demo passwords.");
if (!credentials.owner.includes("@example.test") || !credentials.manager.includes("@example.test")) refuse("the access file does not contain fictional owner/manager accounts.");
if (credentials.receptionPos !== "RCP-01" || credentials.kitchenStation !== "KIT-01") refuse("the access file does not contain the dedicated demo stations.");

const chromePath = process.env.AJAL_DEMO_E2E_CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
await access(chromePath).catch(() => refuse("Google Chrome is unavailable at the configured local path."));
await mkdir(artifactDir, { recursive: true });
const reportPath = resolve(artifactDir, `${runId}-e2e-report.json`);
const failures = [];
const visits = [];
const browserErrors = [];
let browser;

const ownerRoutes = ["dashboard", "hotel", "reservations", "staff", "kitchen", "bar-lounge", "pos", "inventory", "inventory/receive", "purchasing", "money", "reconciliation", "approvals", "hall", "laundry", "reports", "audit"];
const managerRoutes = ["dashboard", "orders", "reservations", "rooms", "kitchen", "bar-lounge", "hall", "laundry", "inventory", "purchase-requests", "staff", "tasks", "clarifications", "cash-handovers", "operational-reports", "audit", "profile", "settings"];
const posRoutes = ["home", "orders", "orders/new", "reception", "laundry", "hall", "pos", "debtors", "clarifications", "profile", "pin-reset", "settings"];
const expectedRooms = Array.from({ length: 19 }, (_, index) => {
  const number = String(101 + index);
  const type = index < 8 ? "Standard" : index < 18 ? "Executive" : "Suite";
  return `${number}:${type}`;
});

function monitor(page, portal) {
  page.on("pageerror", error => browserErrors.push({ portal, kind: "pageerror", message: error.message, url: page.url() }));
  page.on("console", message => {
    if (message.type() !== "error" || /Failed to load resource/i.test(message.text())) return;
    browserErrors.push({ portal, kind: "console", message: message.text(), url: message.location().url || undefined });
  });
  page.on("response", response => {
    if (response.status() < 400) return;
    const url = new URL(response.url());
    const currentPath = new URL(page.url()).pathname;
    const expectedKitchenStaffBoundaryPoll = portal === "kitchen"
      && response.status() === 403
      && url.pathname === "/api/updates"
      && url.searchParams.get("scope") === "staff"
      && ["/staff/home", "/staff/login"].includes(currentPath);
    if (expectedKitchenStaffBoundaryPoll) return;
    browserErrors.push({ portal, kind: "response", message: `HTTP ${response.status()} ${url.pathname}${url.search}` });
  });
}
async function newPortal(portal) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  monitor(page, portal);
  return { context, page };
}
async function signIn(page, portal, identifier, password) {
  const login = portal === "owner" ? "/owner/login" : portal === "manager" ? "/manager/login" : portal === "pos" ? "/staff/login" : "/kitchen/login";
  const expected = portal === "owner" ? "/owner/dashboard" : portal === "manager" ? "/manager/dashboard" : portal === "pos" ? "/staff/home" : "/kitchen/board";
  await page.goto(new URL(login, baseUrl).href, { waitUntil: "domcontentloaded" });
  const identifierLabel = portal === "owner" ? "Username or Email" : portal === "manager" ? "Staff ID or Email" : portal === "pos" ? "POS Centre ID" : "Kitchen Station ID";
  const passwordLabel = portal === "owner" || portal === "manager" ? "Password" : portal === "pos" ? "POS Password" : "Station Password";
  await page.getByLabel(identifierLabel, { exact: true }).fill(identifier);
  await page.getByLabel(passwordLabel, { exact: true }).fill(password);
  const button = portal === "kitchen" ? page.getByRole("button", { name: /Open Kitchen Board/ }) : page.getByRole("button", { name: /^Sign In/ });
  await button.click();
  await page.waitForURL(url => url.pathname === expected, { timeout: 20_000 });
}
async function rootOverflow(page) {
  return page.evaluate(() => ({
    width: innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    bodyText: document.body.innerText.slice(0, 500),
    offenders: [...document.querySelectorAll("body *")].map(element => {
      const rect = element.getBoundingClientRect();
      return {
        tag: element.tagName.toLowerCase(),
        id: element.id || undefined,
        className: typeof element.className === "string" ? element.className.slice(0, 140) : undefined,
        left: Math.round(rect.left),
        right: Math.round(rect.right),
        width: Math.round(rect.width),
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
      };
    }).filter(item => item.right > innerWidth + 2 || item.left < -2).sort((a, b) => b.right - a.right).slice(0, 8),
  }));
}
async function visit(page, portal, path, { expectRequested = true } = {}) {
  const url = new URL(path, baseUrl).href;
  const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25_000 });
  await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => undefined);
  const state = await rootOverflow(page);
  const result = { portal, path: new URL(page.url()).pathname, requested: new URL(url).pathname, status: response?.status() ?? 0, width: state.width, scrollWidth: state.scrollWidth, ...(state.scrollWidth > state.width + 2 ? { overflowOffenders: state.offenders } : {}) };
  visits.push(result);
  if (!response || response.status() >= 400) failures.push(`${portal} ${result.requested}: HTTP ${result.status}`);
  if (expectRequested && result.path !== result.requested) failures.push(`${portal} ${result.requested}: redirected to ${result.path}`);
  if (!state.bodyText.trim()) failures.push(`${portal} ${result.requested}: empty page`);
  if (state.scrollWidth > state.width + 2) failures.push(`${portal} ${result.requested}: root horizontal overflow ${state.scrollWidth}/${state.width}`);
  return result;
}
async function responsive(page, portal, path) {
  for (const width of [390, 768, 1280, 1536]) {
    await page.setViewportSize({ width, height: 900 });
    await visit(page, `${portal}-${width}`, path);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

try {
  browser = await chromium.launch({ headless: true, executablePath: chromePath });
  const owner = await newPortal("owner");
  await signIn(owner.page, "owner", credentials.owner, commonPassword);
  for (const route of ownerRoutes) await visit(owner.page, "owner", `/owner/${route}`);
  await responsive(owner.page, "owner", "/owner/dashboard");

  const manager = await newPortal("manager");
  await signIn(manager.page, "manager", credentials.manager, commonPassword);
  for (const route of managerRoutes) await visit(manager.page, "manager", `/manager/${route}`, { expectRequested: !["reservations", "cash-handovers"].includes(route) });
  if (!visits.some(item => item.requested === "/manager/reservations" && item.path === "/manager/rooms")) failures.push("Legacy manager reservations route did not redirect to the room workspace.");
  if (!visits.some(item => item.requested === "/manager/cash-handovers" && item.path === "/manager/operational-reports")) failures.push("Retired manager cash-handover route did not redirect to operational reports.");
  await responsive(manager.page, "manager", "/manager/dashboard");
  await visit(manager.page, "manager-boundary", "/owner/dashboard", { expectRequested: false });
  if (new URL(manager.page.url()).pathname !== "/owner/login") failures.push("Manager session reached the owner portal.");

  const pos = await newPortal("pos");
  await signIn(pos.page, "pos", credentials.receptionPos, commonPassword);
  for (const route of posRoutes) await visit(pos.page, "pos", `/staff/${route}`);
  await visit(pos.page, "pos-room-catalogue", "/staff/reception");
  await pos.page.locator(".rc-toolbar nav button").filter({ hasText: "Rooms" }).click();
  await pos.page.locator(".rc-room-list button").first().waitFor({ timeout: 10_000 });
  const renderedRooms = await pos.page.locator(".rc-room-list button").evaluateAll(buttons => buttons.map(button => {
    const number = button.querySelector("b")?.textContent?.replace(/^Room\s+/, "").trim() ?? "";
    const type = button.querySelector("small")?.textContent?.trim() ?? "";
    return `${number}:${type}`;
  }));
  if (JSON.stringify(renderedRooms) !== JSON.stringify(expectedRooms)) failures.push("POS room catalogue is not the approved 101–119 Standard/Executive/Suite mapping.");
  await responsive(pos.page, "pos", "/staff/home");
  await visit(pos.page, "removed-shift", "/staff/shift", { expectRequested: false });
  if (new URL(pos.page.url()).pathname !== "/staff/home") failures.push("Legacy staff shift route did not return to the shared POS home.");
  await visit(pos.page, "removed-start-shift", "/staff/start-shift", { expectRequested: false });
  if (new URL(pos.page.url()).pathname !== "/staff/home") failures.push("Legacy start-shift route did not return to the shared POS home.");
  await visit(pos.page, "legacy-kitchen", "/staff/kitchen", { expectRequested: false });
  if (new URL(pos.page.url()).pathname !== "/kitchen/login") failures.push("Legacy POS Kitchen route did not land on the dedicated Kitchen login boundary.");

  const kitchen = await newPortal("kitchen");
  await signIn(kitchen.page, "kitchen", credentials.kitchenStation, kitchenPassword);
  await visit(kitchen.page, "kitchen", "/kitchen/board");
  await visit(kitchen.page, "kitchen", "/kitchen/pin-reset");
  await responsive(kitchen.page, "kitchen", "/kitchen/board");
  await kitchen.page.goto(new URL("/kitchen/board", baseUrl).href, { waitUntil: "networkidle" });
  const kitchenBoundary = await kitchen.page.evaluate(() => ({
    currencyAmounts: (document.body.innerText.match(/₦\s*[\d,.]+/g) ?? []).length,
    financialLinks: [...document.querySelectorAll("a")].map(link => link.getAttribute("href") ?? "").filter(href => /^\/(owner|staff\/(pos|reception)|manager\/money)/.test(href)),
    serverTags: [...document.querySelectorAll("*")].filter(node => /^Server:\s+/i.test(node.textContent?.trim() ?? "")).length,
  }));
  if (kitchenBoundary.currencyAmounts) failures.push("Kitchen board exposed currency amounts.");
  if (kitchenBoundary.financialLinks.length) failures.push("Kitchen board exposed financial or room/POS navigation.");
  if (!kitchenBoundary.serverTags) failures.push("Kitchen board did not show a server-tagged demo ticket.");
  await visit(kitchen.page, "kitchen-boundary", "/staff/home", { expectRequested: false });
  if (new URL(kitchen.page.url()).pathname !== "/staff/login") failures.push("Kitchen Station session reached the POS portal.");

  const meaningfulErrors = browserErrors.filter(error => !/favicon\.ico|Download the React DevTools/i.test(error.message));
  if (meaningfulErrors.length) failures.push(...meaningfulErrors.map(error => `${error.portal} ${error.kind}: ${error.message}`));
  const report = { runId, baseUrl: baseUrl.origin, database: parsedDatabase.pathname.slice(1), visits, browserErrors: meaningfulErrors, failures, passed: failures.length === 0, completedAt: new Date().toISOString() };
  await writeFile(reportPath, JSON.stringify(report, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({ runId, visits: visits.length, browserErrors: meaningfulErrors.length, failures: failures.length, report: reportPath, passed: report.passed }, null, 2));
  if (failures.length) process.exitCode = 1;
} finally {
  await browser?.close();
}
