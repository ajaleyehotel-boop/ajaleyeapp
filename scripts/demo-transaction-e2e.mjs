// Disposable, local-only end-to-end proof for one complete server-to-Kitchen
// transaction. The runner never prints station passwords, staff PINs, or
// verification tokens and refuses every non-loopback/non-test database.
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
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

function refuse(message) { throw new Error(`Demo transaction E2E refused: ${message}`); }
if (!/^AJAL_TEST_WEEK_[A-Z0-9_-]+$/.test(runId)) refuse("set a valid AJAL_DEMO_E2E_RUN_ID.");
if (baseUrl.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(baseUrl.hostname)) refuse("the app URL must be loopback HTTP.");
if (!disposableUrl || disposableUrl !== applicationUrl) refuse("DATABASE_URL must exactly equal AJAL_TEST_WEEK_DATABASE_URL.");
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

const commonPassword = process.env.AJAL_DEMO_E2E_PASSWORD ?? lineValue("Local password (all fictional test accounts)");
const kitchenPassword = process.env.AJAL_DEMO_E2E_KITCHEN_PASSWORD ?? lineValue("Kitchen Station password");
const staffPin = process.env.AJAL_DEMO_E2E_STAFF_PIN ?? lineValue("Four-digit staff PIN");
const kitchenPin = process.env.AJAL_DEMO_E2E_KITCHEN_PIN ?? staffPin;
const credentials = {
  manager: lineValue("Fictional Operations Manager"),
  receptionPos: lineValue("Reception POS Centre") || "RCP-01",
  kitchenStation: lineValue("Kitchen Station") || "KIT-01",
  receptionEmployee: lineValue("Reception employee"),
  kitchenEmployee: lineValue("Kitchen employee"),
};
if (!commonPassword || commonPassword.length < 14 || !kitchenPassword || kitchenPassword.length < 14) refuse("the restricted access file is missing strong demo passwords.");
if (!/^\d{4}$/.test(staffPin) || !/^\d{4}$/.test(kitchenPin)) refuse("the staff PINs must contain exactly four digits.");
if (!credentials.manager.includes("@example.test")) refuse("the access file is missing the fictional manager account.");
if (credentials.receptionPos !== "RCP-01" || credentials.kitchenStation !== "KIT-01") refuse("the dedicated demo stations are missing.");
if (!/^[A-Z]{2,5}$/.test(credentials.receptionEmployee) || !/^[A-Z]{2,5}$/.test(credentials.kitchenEmployee)) refuse("the access file is missing name-based employee IDs.");

const chromePath = process.env.AJAL_DEMO_E2E_CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
await access(chromePath).catch(() => refuse("Google Chrome is unavailable at the configured local path."));
await mkdir(artifactDir, { recursive: true });
const reportPath = resolve(artifactDir, `${runId}-transaction-e2e-report.json`);
const prisma = new PrismaClient({ datasources: { db: { url: disposableUrl } } });
const failures = [];
const browserErrors = [];
const tokens = [];
const checks = {
  posSignedIn: false,
  serverVerified: false,
  appDatabaseIdentityVerified: false,
  foodOrderCreated: false,
  immutableServerAttributed: false,
  posOrderVisible: false,
  kitchenSignedIn: false,
  serverTagVisibleInKitchen: false,
  kitchenAccepted: false,
  kitchenPreparing: false,
  productionRecorded: false,
  kitchenReady: false,
  issueRecorded: false,
  kitchenCollected: false,
  finalKitchenEvidenceVisible: false,
  managerSignedIn: false,
  managerOversightVisible: false,
};
let browser;
let orderReference = "";

function safeMessage(reason) {
  let message = reason instanceof Error ? reason.message : String(reason);
  for (const secret of [commonPassword, kitchenPassword, staffPin, kitchenPin, ...tokens]) {
    if (secret) message = message.replaceAll(secret, "[redacted]");
  }
  return message.replace(/(?:verificationToken|token)["'=:\s]+[^\s"'}&,]+/gi, "token=[redacted]");
}
function fail(message) { failures.push(safeMessage(message)); }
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
async function json(response) { return response.json().catch(() => ({})); }
async function expectOk(response, label, expected = 200) {
  const body = await json(response);
  if (response.status() !== expected) throw new Error(`${label}: expected HTTP ${expected}, received ${response.status()} (${body.error ?? "no public error"}).`);
  return body;
}
async function signIn(page, portal, identifier, password) {
  const login = portal === "pos" ? "/staff/login" : portal === "kitchen" ? "/kitchen/login" : "/manager/login";
  const expected = portal === "pos" ? "/staff/home" : portal === "kitchen" ? "/kitchen/board" : "/manager/dashboard";
  const identifierLabel = portal === "pos" ? "POS Centre ID" : portal === "kitchen" ? "Kitchen Station ID" : "Staff ID or Email";
  const passwordLabel = portal === "pos" ? "POS Password" : portal === "kitchen" ? "Station Password" : "Password";
  await page.goto(new URL(login, baseUrl).href, { waitUntil: "domcontentloaded", timeout: 25_000 });
  await page.getByLabel(identifierLabel, { exact: true }).fill(identifier);
  await page.getByLabel(passwordLabel, { exact: true }).fill(password);
  const button = portal === "kitchen" ? page.getByRole("button", { name: /Open Kitchen Board/ }) : page.getByRole("button", { name: /^Sign In/ });
  await button.click();
  await page.waitForURL(url => url.pathname === expected, { timeout: 20_000 });
}

try {
  const station = await prisma.user.findFirst({
    where: { staffId: credentials.kitchenStation, active: true, role: "STAFF", permissions: { equals: ["kitchen.station"] } },
    include: { outlets: true },
  });
  if (!station || station.outlets.length !== 1) refuse("the disposable Kitchen Station is unavailable or ambiguously assigned.");
  if (station.propertyId !== `${runId}_property`) refuse("the direct database connection does not contain this run's disposable property marker.");
  const server = await prisma.user.findFirst({
    where: {
      staffId: credentials.receptionEmployee,
      propertyId: station.propertyId,
      active: true,
      role: "STAFF",
      permissions: { has: "order.create" },
      outlets: { some: {} },
    },
    select: { id: true, name: true, staffId: true },
  });
  const kitchenEmployee = await prisma.user.findFirst({
    where: {
      staffId: credentials.kitchenEmployee,
      propertyId: station.propertyId,
      active: true,
      role: "STAFF",
      permissions: { has: "kitchen.record_production" },
      NOT: { permissions: { hasSome: ["pos.login", "kitchen.station"] } },
      outlets: { some: { outletId: station.outlets[0].outletId } },
    },
    select: { id: true, name: true, staffId: true },
  });
  const food = await prisma.product.findFirst({
    where: { propertyId: station.propertyId, active: true, productionClass: "FOOD" },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  if (!server || !kitchenEmployee || !food) refuse("the disposable server, Kitchen employee, or FOOD catalogue item is missing.");

  browser = await chromium.launch({ headless: true, executablePath: chromePath });
  const posContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const posPage = await posContext.newPage();
  monitor(posPage, "pos-transaction");
  await signIn(posPage, "pos", credentials.receptionPos, commonPassword);
  checks.posSignedIn = true;

  const posDevice = `demo-pos-${randomUUID()}`;
  const serverProof = await expectOk(await posPage.request.post(new URL("/api/staff/verification", baseUrl).href, {
    data: { staffId: server.staffId, pin: staffPin, deviceId: posDevice, purpose: "ORDER" },
  }), "Server verification");
  if (!serverProof.token) throw new Error("Server verification returned no one-action proof.");
  if (serverProof.staff?.id !== server.id || serverProof.staff?.staffId !== server.staffId || serverProof.staff?.name !== server.name) {
    refuse("the loopback app is not reading the same disposable employee record as the direct database connection.");
  }
  tokens.push(serverProof.token);
  checks.serverVerified = true;
  checks.appDatabaseIdentityVerified = true;

  const orderBody = await expectOk(await posPage.request.post(new URL("/api/staff/orders", baseUrl).href, {
    data: {
      idempotencyKey: randomUUID(),
      verificationToken: serverProof.token,
      occurredAt: new Date().toISOString(),
      deviceId: posDevice,
      serviceLocation: "WALK_IN",
      specialRequests: "Disposable end-to-end Kitchen reconciliation test",
      intendedPaymentPoint: "RECEPTION",
      items: [{ productId: food.id, quantity: 1, destination: "KITCHEN" }],
    },
  }), "Food order creation", 201);
  if (!orderBody.id || !orderBody.reference) throw new Error("Order creation returned no order identity.");
  orderReference = orderBody.reference;
  checks.foodOrderCreated = true;

  const createdOrder = await prisma.order.findUnique({
    where: { id: orderBody.id },
    include: { staff: { select: { id: true, name: true, staffId: true } }, items: { include: { product: true } }, productionTickets: true },
  });
  if (!createdOrder || createdOrder.staffId !== server.id || createdOrder.staff.staffId !== server.staffId || createdOrder.staff.name !== server.name) throw new Error("The new order was not immutably attributed to the verified server.");
  const orderItem = createdOrder.items.find(item => item.productId === food.id && item.destination === "KITCHEN");
  if (!orderItem || !createdOrder.productionTickets.some(ticket => ticket.department === "KITCHEN")) throw new Error("The FOOD order did not create a Kitchen-routed item and ticket.");
  checks.immutableServerAttributed = true;

  await posPage.goto(new URL("/staff/orders", baseUrl).href, { waitUntil: "networkidle", timeout: 25_000 });
  await posPage.getByText(orderReference, { exact: false }).first().waitFor({ timeout: 15_000 });
  checks.posOrderVisible = true;

  const kitchenContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const kitchenPage = await kitchenContext.newPage();
  monitor(kitchenPage, "kitchen-transaction");
  await signIn(kitchenPage, "kitchen", credentials.kitchenStation, kitchenPassword);
  checks.kitchenSignedIn = true;
  await kitchenPage.getByText(orderReference, { exact: true }).first().waitFor({ timeout: 15_000 });
  await kitchenPage.getByText(`Server: ${server.name} · ${server.staffId}`, { exact: true }).first().waitFor({ timeout: 15_000 });
  checks.serverTagVisibleInKitchen = true;

  const kitchenDevice = `demo-kitchen-${randomUUID()}`;
  async function kitchenProof() {
    const body = await expectOk(await kitchenPage.request.post(new URL("/api/kitchen/verification", baseUrl).href, {
      data: { staffId: kitchenEmployee.staffId, pin: kitchenPin, deviceId: kitchenDevice },
    }), "Kitchen employee verification");
    if (!body.token) throw new Error("Kitchen verification returned no one-action proof.");
    if (body.employee?.id !== kitchenEmployee.id || body.employee?.staffId !== kitchenEmployee.staffId || body.employee?.name !== kitchenEmployee.name) {
      refuse("the loopback Kitchen app is not reading the same disposable employee record as the direct database connection.");
    }
    tokens.push(body.token);
    return body.token;
  }
  async function kitchenAction(action, details = {}) {
    const token = await kitchenProof();
    return expectOk(await kitchenPage.request.post(new URL("/api/kitchen/operations", baseUrl).href, {
      data: { eventId: randomUUID(), verificationToken: token, deviceId: kitchenDevice, action, orderId: createdOrder.id, ...details },
    }), `Kitchen ${action}`);
  }

  await kitchenAction("ACCEPT");
  checks.kitchenAccepted = true;
  await kitchenAction("PREPARE");
  checks.kitchenPreparing = true;
  await kitchenAction("PRODUCTION", { itemId: orderItem.id, received: 1, prepared: 1, rejected: 0, extras: 0, remakes: 0, waste: 0 });
  checks.productionRecorded = true;
  await kitchenAction("READY");
  checks.kitchenReady = true;
  await kitchenAction("ISSUE", { itemId: orderItem.id, issued: 1 });
  checks.issueRecorded = true;
  await kitchenAction("COLLECT");
  checks.kitchenCollected = true;

  const completedOrder = await prisma.order.findUnique({
    where: { id: createdOrder.id },
    select: {
      staffId: true,
      productionTickets: { where: { department: "KITCHEN" }, select: { status: true } },
      items: { where: { id: orderItem.id }, select: { productionEvents: { select: { type: true, quantity: true, employeeId: true, stationAccountId: true, shiftId: true } } } },
    },
  });
  const evidence = completedOrder?.items[0]?.productionEvents ?? [];
  if (completedOrder?.staffId !== server.id || completedOrder.productionTickets[0]?.status !== "COLLECTED") throw new Error("The completed Kitchen flow changed server attribution or did not reach COLLECTED.");
  if (!evidence.some(event => event.type === "PREPARED" && Number(event.quantity) === 1) || !evidence.some(event => event.type === "ISSUED" && Number(event.quantity) === 1)) throw new Error("Prepared and issued evidence were not independently recorded.");
  if (evidence.some(event => event.employeeId !== kitchenEmployee.id || event.stationAccountId !== station.id || event.shiftId !== null)) throw new Error("Kitchen evidence lost employee/station attribution or incorrectly used a shift.");

  await kitchenPage.reload({ waitUntil: "networkidle", timeout: 25_000 });
  await kitchenPage.getByText(orderReference, { exact: true }).first().waitFor({ timeout: 15_000 });
  await kitchenPage.getByText("1/1 issued", { exact: true }).first().waitFor({ timeout: 15_000 });
  await kitchenPage.getByText("Matched", { exact: true }).first().waitFor({ timeout: 15_000 });
  checks.finalKitchenEvidenceVisible = true;

  const managerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const managerPage = await managerContext.newPage();
  monitor(managerPage, "manager-kitchen-oversight");
  await signIn(managerPage, "manager", credentials.manager, commonPassword);
  checks.managerSignedIn = true;
  await managerPage.goto(new URL("/manager/kitchen", baseUrl).href, { waitUntil: "networkidle", timeout: 25_000 });
  await managerPage.getByText(orderReference, { exact: true }).first().waitFor({ timeout: 15_000 });
  await managerPage.getByText(`Server: ${server.name} · ${server.staffId}`, { exact: true }).first().waitFor({ timeout: 15_000 });
  await managerPage.getByText("Kitchen issued").first().waitFor({ timeout: 15_000 });
  checks.managerOversightVisible = true;

  await Promise.all([posContext.close(), kitchenContext.close(), managerContext.close()]);
} catch (reason) {
  fail(reason);
} finally {
  await browser?.close().catch(() => undefined);
  await prisma.$disconnect().catch(() => undefined);
  const meaningfulErrors = browserErrors.filter(error => !/favicon\.ico|Download the React DevTools/i.test(error.message));
  failures.push(...meaningfulErrors.map(error => `${error.portal} ${error.kind}: ${error.message}`));
  const report = {
    runId,
    baseUrl: baseUrl.origin,
    database: databaseName,
    orderCreated: Boolean(orderReference),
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
