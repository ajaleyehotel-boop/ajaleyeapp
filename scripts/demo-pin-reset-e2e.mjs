// Disposable, local-only end-to-end proof for the staff PIN reset journey.
// This runner inserts reset-token digests directly into a disposable demo
// database; it never sends email and never prints passwords, PINs, or tokens.
import { PrismaClient } from "@prisma/client";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { relative, resolve } from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("../.tmp/browser-tools/node_modules/playwright");
const root = resolve(import.meta.dirname, "..");
const runId = process.env.AJAL_DEMO_E2E_RUN_ID ?? "";
const baseUrl = new URL(process.env.AJAL_DEMO_E2E_BASE_URL ?? "http://127.0.0.1:3000");
const disposableUrl = process.env.AJAL_TEST_WEEK_DATABASE_URL ?? "";
const applicationUrl = process.env.DATABASE_URL ?? "";

function refuse(message) { throw new Error(`Demo PIN-reset E2E refused: ${message}`); }
if (!/^AJAL_TEST_WEEK_[A-Z0-9_-]+$/.test(runId)) refuse("set a valid AJAL_DEMO_E2E_RUN_ID.");
if (baseUrl.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(baseUrl.hostname)) refuse("the app URL must be loopback HTTP.");
if (!disposableUrl || !applicationUrl || disposableUrl !== applicationUrl) refuse("DATABASE_URL must exactly equal AJAL_TEST_WEEK_DATABASE_URL.");
const parsedDatabase = new URL(disposableUrl);
const databaseName = parsedDatabase.pathname.slice(1);
if (!["127.0.0.1", "localhost"].includes(parsedDatabase.hostname) || !databaseName.startsWith("ajaleye_test_week_")) refuse("the database must be a loopback ajaleye_test_week_* database.");

const artifactDir = resolve(root, ".tmp", "development-test-weeks");
const accessPath = resolve(artifactDir, `${runId}-local-access.txt`);
const accessRelative = relative(artifactDir, accessPath);
if (!accessRelative || accessRelative.startsWith("..") || resolve(artifactDir, accessRelative) !== accessPath) refuse("the access file escaped the restricted artifact directory.");
const accessText = await readFile(accessPath, "utf8").catch(() => refuse(`missing restricted access file for ${runId}.`));
const lineValue = (...labels) => {
  for (const label of labels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = accessText.match(new RegExp(`^${escaped}:\\s*(.+)$`, "mi"));
    if (match?.[1]?.trim()) return match[1].trim();
  }
  return "";
};
const kitchenStationId = lineValue("Kitchen Station") || "KIT-01";
const kitchenEmployeeId = lineValue("Kitchen employee");
const commonPassword = lineValue("Local password (all fictional test accounts)");
const stationPassword = process.env.AJAL_DEMO_E2E_KITCHEN_PASSWORD ?? (lineValue("Kitchen Station password") || commonPassword);
const originalPin = lineValue("Four-digit staff PIN");
if (kitchenStationId !== "KIT-01" || !/^[A-Z]{2,5}$/.test(kitchenEmployeeId)) refuse("the access file does not contain the dedicated Kitchen station and name-based employee ID.");
if (!stationPassword || stationPassword.length < 14) refuse("the restricted access file is missing the strong Kitchen Station password.");
if (!/^\d{4}$/.test(originalPin)) refuse("the restricted access file is missing the disposable four-digit staff PIN.");

let newPin = process.env.AJAL_DEMO_E2E_RESET_PIN ?? "";
if (newPin && !/^\d{4}$/.test(newPin)) refuse("AJAL_DEMO_E2E_RESET_PIN must contain exactly four digits.");
while (!newPin || newPin === originalPin) newPin = String(randomInt(0, 10_000)).padStart(4, "0");

const chromePath = process.env.AJAL_DEMO_E2E_CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
await access(chromePath).catch(() => refuse("Google Chrome is unavailable at the configured local path."));
await mkdir(artifactDir, { recursive: true });
const reportPath = resolve(artifactDir, `${runId}-pin-reset-e2e-report.json`);
const prisma = new PrismaClient({ datasources: { db: { url: disposableUrl } } });
const failures = [];
const browserErrors = [];
const checks = {
  resetPageLoaded: false,
  tokenRemovedFromAddressBar: false,
  resetSucceeded: false,
  resetStateCommitted: false,
  replayRejected: false,
  expiredTokenRejected: false,
  kitchenStationSignedIn: false,
  newPinVerifiedAtKitchen: false,
};
let browser;
let resetToken = "";
let expiredToken = "";

function digest(value) { return createHash("sha256").update(value, "utf8").digest("hex"); }
function safeMessage(reason) {
  let message = reason instanceof Error ? reason.message : String(reason);
  for (const secret of [resetToken, expiredToken, newPin, originalPin, stationPassword, commonPassword]) {
    if (secret) message = message.replaceAll(secret, "[redacted]");
  }
  return message.replace(/#token=[^\s&]+/gi, "#token=[redacted]");
}
function monitor(page, portal) {
  page.on("pageerror", error => browserErrors.push({ portal, kind: "pageerror", message: safeMessage(error) }));
  page.on("console", message => {
    if (message.type() !== "error" || /Failed to load resource/i.test(message.text())) return;
    browserErrors.push({ portal, kind: "console", message: safeMessage(message.text()), url: message.location().url || undefined });
  });
  page.on("response", response => {
    if (response.status() < 400) return;
    const url = new URL(response.url());
    browserErrors.push({ portal, kind: "response", message: `HTTP ${response.status()} ${url.pathname}${url.search}` });
  });
}
async function expectStatus(response, expected, label) {
  if (response.status() !== expected) failures.push(`${label}: expected HTTP ${expected}, received HTTP ${response.status()}.`);
  return response.status() === expected;
}

try {
  const station = await prisma.user.findFirst({
    where: { staffId: kitchenStationId, active: true, role: "STAFF", permissions: { equals: ["kitchen.station"] } },
    include: { outlets: true },
  });
  if (!station || station.outlets.length !== 1) refuse("the disposable Kitchen station is missing or not assigned to exactly one outlet.");
  const employee = await prisma.user.findFirst({
    where: {
      staffId: kitchenEmployeeId,
      propertyId: station.propertyId,
      active: true,
      role: "STAFF",
      permissions: { has: "kitchen.record_production" },
      NOT: { permissions: { hasSome: ["pos.login", "kitchen.station"] } },
      outlets: { some: { outletId: station.outlets[0].outletId } },
    },
    select: { id: true, propertyId: true, transactionPinVersion: true },
  });
  if (!employee) refuse("the disposable Kitchen employee is missing or outside the station assignment.");

  await prisma.user.update({
    where: { id: employee.id },
    data: { pinFailedAttempts: 2, pinLockedUntil: new Date(Date.now() + 5 * 60_000) },
  });
  resetToken = randomBytes(32).toString("base64url");
  const resetRecord = await prisma.staffPinResetToken.create({
    data: {
      propertyId: employee.propertyId,
      userId: employee.id,
      requestedByPosId: station.id,
      tokenHash: digest(resetToken),
      expiresAt: new Date(Date.now() + 15 * 60_000),
      deliveryStatus: "SENT",
      sentAt: new Date(),
    },
  });

  browser = await chromium.launch({ headless: true, executablePath: chromePath });
  const resetContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const resetPage = await resetContext.newPage();
  monitor(resetPage, "pin-reset");
  await resetPage.goto(new URL(`/staff-pin-reset#token=${encodeURIComponent(resetToken)}`, baseUrl).href, { waitUntil: "domcontentloaded", timeout: 25_000 });
  await resetPage.getByLabel("New four-digit PIN", { exact: true }).waitFor({ timeout: 15_000 });
  checks.resetPageLoaded = true;
  await resetPage.waitForFunction(() => location.hash === "", undefined, { timeout: 5_000 });
  checks.tokenRemovedFromAddressBar = await resetPage.evaluate(() => location.hash === "" && !location.href.includes("token="));
  if (!checks.tokenRemovedFromAddressBar) failures.push("Reset token remained in the browser address bar.");
  await resetPage.getByLabel("New four-digit PIN", { exact: true }).fill(newPin);
  await resetPage.getByLabel("Confirm four-digit PIN", { exact: true }).fill(newPin);
  await resetPage.getByRole("button", { name: "Save Private PIN" }).click();
  await resetPage.getByRole("heading", { name: "PIN Saved" }).waitFor({ timeout: 20_000 });
  checks.resetSucceeded = true;

  const committed = await prisma.user.findUnique({
    where: { id: employee.id },
    select: { transactionPinVersion: true, pinFailedAttempts: true, pinLockedUntil: true, pinUpdatedAt: true },
  });
  const usedReset = await prisma.staffPinResetToken.findUnique({ where: { id: resetRecord.id }, select: { usedAt: true } });
  checks.resetStateCommitted = !!committed && committed.transactionPinVersion === employee.transactionPinVersion + 1 && committed.pinFailedAttempts === 0 && committed.pinLockedUntil === null && !!committed.pinUpdatedAt && !!usedReset?.usedAt;
  if (!checks.resetStateCommitted) failures.push("The reset did not atomically update the PIN version, clear the lock, and consume the token.");

  const replayResponse = await resetPage.request.post(new URL("/api/staff/pin-reset/complete", baseUrl).href, {
    data: { token: resetToken, pin: newPin, confirmPin: newPin },
  });
  checks.replayRejected = await expectStatus(replayResponse, 400, "Consumed reset-token replay");

  expiredToken = randomBytes(32).toString("base64url");
  await prisma.staffPinResetToken.create({
    data: {
      propertyId: employee.propertyId,
      userId: employee.id,
      requestedByPosId: station.id,
      tokenHash: digest(expiredToken),
      expiresAt: new Date(Date.now() - 60_000),
      deliveryStatus: "SENT",
      sentAt: new Date(Date.now() - 2 * 60_000),
    },
  });
  const expiredResponse = await resetPage.request.post(new URL("/api/staff/pin-reset/complete", baseUrl).href, {
    data: { token: expiredToken, pin: newPin, confirmPin: newPin },
  });
  checks.expiredTokenRejected = await expectStatus(expiredResponse, 400, "Expired reset token");
  await resetContext.close();

  const kitchenContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const kitchenPage = await kitchenContext.newPage();
  monitor(kitchenPage, "kitchen-verification");
  await kitchenPage.goto(new URL("/kitchen/login", baseUrl).href, { waitUntil: "domcontentloaded", timeout: 25_000 });
  await kitchenPage.getByLabel("Kitchen Station ID", { exact: true }).fill(kitchenStationId);
  await kitchenPage.getByLabel("Station Password", { exact: true }).fill(stationPassword);
  await kitchenPage.getByRole("button", { name: "Open Kitchen Board" }).click();
  await kitchenPage.waitForURL(url => url.pathname === "/kitchen/board", { timeout: 20_000 });
  checks.kitchenStationSignedIn = true;
  await kitchenPage.getByLabel("Kitchen employee Staff ID", { exact: true }).fill(kitchenEmployeeId);
  await kitchenPage.getByLabel("Four-digit Kitchen staff PIN", { exact: true }).fill(newPin);
  await kitchenPage.getByRole("button", { name: "Verify for one action" }).click();
  await kitchenPage.getByText("Verified for one action", { exact: true }).waitFor({ timeout: 20_000 });
  checks.newPinVerifiedAtKitchen = true;
  await kitchenContext.close();
} catch (reason) {
  failures.push(safeMessage(reason));
} finally {
  await browser?.close().catch(() => undefined);
  await prisma.$disconnect().catch(() => undefined);
  const meaningfulErrors = browserErrors.filter(error => !/favicon\.ico|Download the React DevTools/i.test(error.message));
  failures.push(...meaningfulErrors.map(error => `${error.portal} ${error.kind}: ${error.message}`));
  const report = {
    runId,
    baseUrl: baseUrl.origin,
    database: databaseName,
    emailSent: false,
    checks,
    browserErrors: meaningfulErrors,
    failures,
    passed: failures.length === 0 && Object.values(checks).every(Boolean),
    completedAt: new Date().toISOString(),
  };
  await writeFile(reportPath, JSON.stringify(report, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({ runId, checks: Object.keys(checks).length, browserErrors: meaningfulErrors.length, failures: failures.length, report: reportPath, passed: report.passed }, null, 2));
  if (!report.passed) process.exitCode = 1;
}
