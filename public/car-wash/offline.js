"use strict";

const storageKey = "ajaleye.car-wash.device.v1";
const $ = id => document.getElementById(id);
const money = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 2 });
const day = value => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" })
  .formatToParts(new Date(value)).reduce((parts, part) => {
    if (part.type !== "literal") parts[part.type] = part.value;
    return parts;
  }, {});
const dateKey = value => {
  const date = day(value);
  return `${date.year}-${date.month}-${date.day}`;
};
const amount = minor => money.format(minor / 100);
const minor = value => Math.round(Number(value) * 100);
const numberLimit = 10_000_000_000;
const methods = { CASH: "Cash", BANK_TRANSFER: "Transfer", POS_CARD: "POS", DEBT: "Debt" };
const supplies = { FUEL: "Fuel", LIQUID_WASH: "Liquid wash", ENGINE_OIL: "Engine oil" };
const actions = {
  CREATE_JOB: "Wash", FINISH_JOB: "Wash completion", PAY_JOB: "Payment", SAVE_DEBT: "Debt",
  RECORD_STOCK: "Purchase", REQUEST_RESTOCK: "Restock request", SUBMIT_HANDOVER: "Handover",
};
const encode = new TextEncoder();
const decode = new TextDecoder();
const pack = bytes => {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
  }
  return btoa(binary);
};
const unpack = value => Uint8Array.from(atob(value), character => character.charCodeAt(0));
let localKey;
let salt;
let deviceCredential;
let state;
let releaseTab;
let syncing = false;
let saving = false;
let blockedHandover = false;
let paymentTarget;
let unlockFailures = 0;
let writes = Promise.resolve();
let customHandoverRange;
let unlocking = false;

function changeState(update) {
  const task = writes.then(async () => {
    const next = structuredClone(state);
    if (update(next) !== false) await persist(next);
  });
  writes = task.catch(() => {});
  return task;
}

function note(message, error = false) {
  $("notice").textContent = message;
  $("notice").toggleAttribute("data-error", error);
}

function savedDevice() {
  return JSON.parse(localStorage.getItem(storageKey) ?? "null");
}

async function derive(password, deviceSalt) {
  const material = await crypto.subtle.importKey("raw", encode.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: deviceSalt, iterations: 310_000, hash: "SHA-256" },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

function supportsDeviceUnlock() {
  return !!(globalThis.PublicKeyCredential && navigator.credentials?.create && navigator.credentials?.get);
}

const randomBytes = length => crypto.getRandomValues(new Uint8Array(length));

async function importDeviceKey(result) {
  const first = result?.results?.first;
  if (!first || first.byteLength !== 32) throw Error("This phone or browser does not support encrypted offline unlock. Use your device password instead.");
  try {
    return await crypto.subtle.importKey("raw", first, "AES-GCM", false, ["encrypt", "decrypt"]);
  } finally {
    new Uint8Array(first).fill(0);
  }
}

async function unlockDeviceKey(credentialId, deviceSalt) {
  if (!supportsDeviceUnlock()) throw Error("Open this register in the browser that was used to set up phone unlock.");
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32), timeout: 60_000, userVerification: "required",
      allowCredentials: [{ id: unpack(credentialId), type: "public-key", transports: ["internal"] }],
      extensions: { prf: { eval: { first: deviceSalt } } },
    },
  });
  if (!assertion || pack(new Uint8Array(assertion.rawId)) !== credentialId || assertion.authenticatorAttachment === "cross-platform") {
    throw Error("Unlock with the phone or computer used to set up this register.");
  }
  return importDeviceKey(assertion.getClientExtensionResults().prf);
}

async function enrollDeviceKey() {
  if (!supportsDeviceUnlock()) throw Error("Phone unlock is unavailable in this browser.");
  const nextSalt = randomBytes(32);
  const credential = await navigator.credentials.create({
    publicKey: {
      challenge: randomBytes(32), timeout: 60_000, attestation: "none",
      rp: { name: "Ajaleye Car Wash" },
      user: { id: randomBytes(32), name: "car-wash-offline", displayName: "Ajaleye offline register" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" },
      extensions: { prf: { eval: { first: nextSalt } } },
    },
  });
  if (!credential || credential.authenticatorAttachment === "cross-platform") throw Error("Set up unlock using this phone or computer.");
  const prf = credential.getClientExtensionResults().prf;
  if (!prf?.enabled && !prf?.results?.first) throw Error("This phone or browser does not support encrypted offline unlock. Use your device password instead.");
  const credentialId = pack(new Uint8Array(credential.rawId));
  const key = prf.results?.first ? await importDeviceKey(prf) : await unlockDeviceKey(credentialId, nextSalt);
  return { key, salt: nextSalt, credentialId };
}

async function persist(next) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, localKey, encode.encode(JSON.stringify(next)));
  localStorage.setItem(storageKey, JSON.stringify({
    salt: pack(salt), iv: pack(iv), data: pack(new Uint8Array(encrypted)),
    ...(deviceCredential ? { credentialId: deviceCredential } : {}),
  }));
  state = next;
}

function initialize(snapshot) {
  const { grant, stationId, propertyId, rates, jobs, purchases, handover, resetAt = null } = snapshot;
  return { grant, stationId, propertyId, rates, jobs, purchases, handovers: { [handover.day]: handover }, queue: [], resetAt };
}

function rebuildAfterReset(previous, snapshot) {
  const fresh = initialize(snapshot);
  const cutoff = Date.parse(snapshot.resetAt);
  const cancelledJobs = new Set(previous.queue.filter(entry => entry.payload.action === "CREATE_JOB" &&
    Date.parse(entry.recordedAt) <= cutoff).map(entry => `local:${entry.requestId}`));
  for (const entry of previous.queue) {
    const payload = entry.payload;
    const job = payload.jobId && fresh.jobs.find(item => item.id === payload.jobId);
    if (Date.parse(entry.recordedAt) <= cutoff || cancelledJobs.has(payload.jobId)) continue;
    const previousJob = payload.jobId && previous.jobs.find(item => item.id === payload.jobId);
    if (!job && previousJob && Date.parse(previousJob.createdAt) <= cutoff) continue;
    if (payload.action === "CREATE_JOB") {
      const id = `local:${entry.requestId}`;
      const original = previous.jobs.find(item => item.id === id);
      const rate = previous.rates.find(item => item.id === payload.rateId);
      const price = payload.rateId === "rug-washing" ? payload.agreedPriceMinor : original?.priceMinor ?? rate?.priceMinor;
      fresh.jobs.unshift({
        id, reference: `Device ${entry.requestId.slice(0, 6)}`,
        vehicleType: original?.vehicleType ?? rate?.name ?? "Rug Washing",
        stage: "QUEUED", createdAt: entry.recordedAt, priceMinor: price, balanceMinor: price, payments: [], hasDebt: false,
      });
    } else if (payload.action === "FINISH_JOB" && job) {
      job.stage = "COLLECTED";
    } else if (payload.action === "PAY_JOB" && job) {
      job.balanceMinor -= payload.amountMinor;
      job.payments.push({ method: payload.method, amountMinor: payload.amountMinor, paidAt: entry.recordedAt });
      handoverFor(fresh, dateKey(entry.recordedAt))[payload.method === "CASH" ? "cashMinor" : "nonCashMinor"] += payload.amountMinor;
    } else if (payload.action === "SAVE_DEBT" && job) {
      job.hasDebt = true;
    } else if (payload.action === "RECORD_STOCK") {
      fresh.purchases.unshift({
        resource: payload.resource, litres: payload.litres, costMinor: payload.costMinor,
        paidFromTill: payload.paidFromTill, recordedAt: entry.recordedAt,
      });
      if (payload.paidFromTill) handoverFor(fresh, dateKey(entry.recordedAt)).tillCostsMinor += payload.costMinor;
    } else if (payload.action === "SUBMIT_HANDOVER") {
      handoverFor(fresh, payload.day).submitted = { countedMinor: payload.countedMinor, confirmedAt: null };
    }
    fresh.queue.push(entry);
  }
  // Retained entries are locked to the rates signed when they were recorded.
  if (fresh.queue.length) {
    fresh.grant = previous.grant;
    fresh.rates = previous.rates;
  }
  return fresh;
}

async function refreshReset(snapshot) {
  if (snapshot.stationId !== state.stationId || snapshot.propertyId !== state.propertyId) {
    throw Error("The online station is different from the station enrolled on this device.");
  }
  let applied = false;
  await changeState(next => {
    if (!(Date.parse(snapshot.resetAt) > (Date.parse(next.resetAt) || 0))) return false;
    const fresh = rebuildAfterReset(next, snapshot);
    delete next.mappedJobs;
    Object.assign(next, fresh);
    applied = true;
  });
  if (applied) {
    paymentTarget = undefined;
    $("payment-form").reset();
    $("payment-form").hidden = true;
    renderRates();
    render();
  }
  return applied;
}

function deviceState() {
  const device = savedDevice();
  const paired = !!device;
  const platform = !!device?.credentialId;
  $("unlock-heading").textContent = paired ? "Unlock Car Wash Register" : "Set up offline use";
  $("unlock-description").textContent = platform
    ? "Use your device’s face recognition, fingerprint, or screen lock to open the register offline."
    : paired ? "Use this device’s PIN or password to unlock. You can switch to phone unlock afterward."
      : "Sign in to the station online once, then set up offline unlock on this device.";
  $("platform-unlock").hidden = paired ? !platform : !supportsDeviceUnlock();
  $("platform-unlock").textContent = paired ? "Unlock with this device" : "Set up phone unlock";
  $("unlock").hidden = platform;
  $("unlock-button").textContent = paired ? "Unlock" : "Set up this device";
  $("unlock").elements.passphrase.autocomplete = paired ? "current-password" : "new-password";
}

async function acquireTab() {
  if (!navigator.locks) throw Error("Open this register in an up-to-date browser on a trusted station device.");
  return new Promise((resolve, reject) => {
    void navigator.locks.request(storageKey, { ifAvailable: true }, async lock => {
      if (!lock) { reject(Error("The offline register is open in another tab on this device.")); return; }
      await new Promise(release => { releaseTab = release; resolve(); });
    }).catch(reject);
  });
}

async function request(url, options) {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15000), ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = [401, 403].includes(response.status)
      ? "Sign in to the original Car Wash Station online, then reopen and unlock this register to sync."
      : body.error || "The server is unavailable. Try syncing again.";
    throw Object.assign(new Error(message), { status: response.status, code: body.code });
  }
  return body;
}

async function openRegister({ password, platform }) {
  if (localKey || unlocking) return;
  unlocking = true;
  $("unlock-button").disabled = true;
  $("platform-unlock").disabled = true;
  try {
    if (!globalThis.crypto?.subtle) throw Error("Offline use requires HTTPS or a local browser address.");
    await acquireTab();
    const device = savedDevice();
    if (device && !!device.credentialId !== platform) throw Error("Use the unlock method already set up on this device.");
    if (!platform && !password) throw Error("Enter a device PIN or password.");
    if (device) {
      salt = unpack(device.salt);
      deviceCredential = device.credentialId;
      localKey = platform ? await unlockDeviceKey(deviceCredential, salt) : await derive(password, salt);
    }
    if (device) {
      try {
        const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unpack(device.iv) }, localKey, unpack(device.data));
        state = JSON.parse(decode.decode(plain));
        unlockFailures = 0;
      } catch {
        if (platform) throw Error("The phone unlock could not open the saved register. Keep the saved data and try the original device.");
        unlockFailures++;
        await new Promise(resolve => setTimeout(resolve, Math.min(unlockFailures * 1200, 8000)));
        throw Error("That device password did not unlock the local register.");
      }
    } else {
      const snapshot = await request("/api/car-wash/offline");
      if (platform) {
        const enrolled = await enrollDeviceKey();
        localKey = enrolled.key;
        salt = enrolled.salt;
        deviceCredential = enrolled.credentialId;
      } else {
        salt = randomBytes(16);
        deviceCredential = undefined;
        localKey = await derive(password, salt);
      }
      await persist(initialize(snapshot));
    }
    $("unlock").reset();
    $("locked").hidden = true;
    $("register").hidden = false;
    $("handover-day").value = dateKey(Date.now());
    $("handover-filter").value = "today";
    $("handover-range").reset();
    $("handover-range").hidden = true;
    customHandoverRange = undefined;
    renderRates();
    render();
    note("Register unlocked.");
    void sync(true);
  } catch (error) {
    localKey = null;
    deviceCredential = undefined;
    state = null;
    releaseTab?.();
    releaseTab = undefined;
    note(error.name === "NotAllowedError" ? "Phone unlock was cancelled or is unavailable. Try again using this device." : error.message || "Could not unlock this device.", true);
  } finally {
    unlocking = false;
    $("unlock-button").disabled = false;
    $("platform-unlock").disabled = false;
  }
}

$("unlock").addEventListener("submit", event => {
  event.preventDefault();
  void openRegister({ password: event.currentTarget.elements.passphrase.value, platform: false });
});
$("platform-unlock").addEventListener("click", () => void openRegister({ platform: true }));

$("switch-unlock").addEventListener("click", async () => {
  if (!canSave() || syncing || deviceCredential) return;
  saving = true;
  renderControls();
  const previous = { key: localKey, salt };
  try {
    const enrolled = await enrollDeviceKey();
    localKey = enrolled.key;
    salt = enrolled.salt;
    deviceCredential = enrolled.credentialId;
    await persist(state);
    note("Phone unlock is ready. Your saved entries are still on this device.");
  } catch (error) {
    localKey = previous.key;
    salt = previous.salt;
    deviceCredential = undefined;
    note(error.name === "NotAllowedError" ? "Phone unlock setup was cancelled. Your device password still works." : error.message, true);
  } finally {
    saving = false;
    renderControls();
  }
});

function canSave() {
  if (!state || saving) return false;
  return true;
}

async function enqueue(payload, apply) {
  if (!canSave()) return false;
  saving = true;
  renderControls();
  try {
    const requestId = crypto.randomUUID();
    const recordedAt = new Date().toISOString();
    await changeState(next => {
      const previous = next.jobs.find(job => job.id === payload.jobId);
      const mappedId = next.mappedJobs?.[payload.jobId];
      const jobId = previous ? payload.jobId : mappedId;
      const entry = jobId && jobId !== payload.jobId ? { ...payload, jobId } : payload;
      apply(next, requestId, recordedAt, jobId);
      next.queue.push({ requestId, payload: entry, recordedAt });
    });
    render();
    note("Saved on this device.");
    return true;
  } catch (error) {
    note(error.message || "The register could not save this entry on the device.", true);
    return false;
  } finally {
    saving = false;
    renderControls();
    if (navigator.onLine) void sync();
  }
}

async function sync(refresh = false) {
  if (!canSave() || syncing || !navigator.onLine || blockedHandover && !refresh) return;
  if (!state.queue.length && !refresh) return;
  syncing = true;
  blockedHandover = false;
  renderControls();
  let testEntriesCleared = false;
  try {
    const initial = await request("/api/car-wash/offline");
    testEntriesCleared = await refreshReset(initial);
    while (state.queue.length) {
      const head = state.queue[0];
      note(`Syncing ${actions[head.payload.action].toLowerCase()}…`);
      const result = await request("/api/car-wash", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ portal: "staff", requestId: head.requestId, payload: head.payload,
          offline: { grant: state.grant, recordedAt: head.recordedAt } }),
      });
      await changeState(next => {
        next.queue.shift();
        if (head.payload.action === "CREATE_JOB") {
          if (!result.id) throw Error("The server did not return the saved wash ID.");
          const localId = `local:${head.requestId}`;
          const job = next.jobs.find(item => item.id === localId);
          if (job) job.id = result.id;
          (next.mappedJobs ??= {})[localId] = result.id;
          for (const pending of next.queue) {
            if (pending.payload.jobId === localId) pending.payload.jobId = result.id;
          }
        }
      });
      if (head.payload.action === "CREATE_JOB" && paymentTarget?.jobId === `local:${head.requestId}`) paymentTarget.jobId = result.id;
      render();
    }
    const snapshot = await request("/api/car-wash/offline");
    testEntriesCleared = await refreshReset(snapshot) || testEntriesCleared;
    await changeState(next => {
      if (next.queue.length) return false;
      const fresh = initialize(snapshot);
      Object.assign(next, fresh, { handovers: { ...next.handovers, ...fresh.handovers } });
    });
    renderRates();
    render();
    note(testEntriesCleared ? "Old test entries cleared. Offline unlock is still set up." : "All entries synced.");
  } catch (error) {
    if (error.code === "OFFLINE_QUEUE_RESET") {
      try {
        if (await refreshReset(await request("/api/car-wash/offline"))) {
          note("Old test entries cleared. Offline unlock is still set up.");
          return;
        }
      } catch { /* The server continues to block cleared items until a refresh succeeds. */ }
    }
    blockedHandover = state.queue[0]?.payload.action === "SUBMIT_HANDOVER" && /cash total changed/i.test(error.message);
    note(state.queue.length ? `Sync paused. Local entries are kept. ${error.message}` : error.message, true);
  } finally { syncing = false; renderControls(); }
}

async function reviewHandover() {
  const entry = state?.queue[0];
  if (!canSave() || syncing || !blockedHandover || entry?.payload.action !== "SUBMIT_HANDOVER") return;
  saving = true;
  renderControls();
  try {
    const snapshot = await request("/api/car-wash/offline");
    if (snapshot.stationId !== state.stationId || snapshot.propertyId !== state.propertyId) throw Error("Sign in to the original station.");
    const selectedDay = entry.payload.day;
    const params = new URLSearchParams({ portal: "staff", handoverDay: selectedDay });
    const { handover } = await request(`/api/car-wash?${params}`);
    if (handover.submitted?.confirmedAt) throw Error("The manager already confirmed this handover. Ask the manager to reconcile the local entry.");
    const revised = Math.max(0, handover.expectedMinor);
    if (!window.confirm(`For ${selectedDay}, cash due is now ${amount(revised)}. Submit the original cash count of ${amount(entry.payload.countedMinor)} against this total?`)) return;
    const next = structuredClone(state);
    next.queue[0].requestId = crypto.randomUUID();
    next.queue[0].payload.expectedMinor = handover.expectedMinor;
    const originalCount = entry.payload.countedMinor;
    next.handovers[selectedDay] = { ...handover, submitted: { countedMinor: originalCount, confirmedAt: null } };
    // Later operations for the same day still contribute to the local draft.
    for (const pending of next.queue.slice(1)) {
      if (dateKey(pending.recordedAt) !== selectedDay) continue;
      const { action, method, amountMinor, costMinor, paidFromTill } = pending.payload;
      const row = next.handovers[selectedDay];
      if (action === "PAY_JOB") row[method === "CASH" ? "cashMinor" : "nonCashMinor"] += amountMinor;
      if (action === "RECORD_STOCK" && paidFromTill) row.tillCostsMinor += costMinor;
    }
    await persist(next);
    blockedHandover = false;
    render();
  } catch (error) { note(error.message, true); }
  finally { saving = false; renderControls(); }
  if (!blockedHandover) void sync();
}

function renderControls() {
  const busy = syncing || saving;
  $("register").querySelectorAll("form button, #add-wash, #add-purchase").forEach(button => { button.disabled = saving; });
  $("sync").disabled = $("lock").disabled = busy;
  $("switch-unlock").hidden = !!deviceCredential || !supportsDeviceUnlock();
  $("switch-unlock").disabled = busy;
  $("review").hidden = !blockedHandover;
  $("review").disabled = busy;
  $("connection").textContent = `${navigator.onLine ? "Online" : "Offline"}${state?.queue.length ? ` · ${state.queue.length} to sync` : ""}`;
}

function tableRow(tableId, values) {
  const row = $(tableId).insertRow();
  for (const value of values) {
    const cell = row.insertCell();
    if (value instanceof Node) cell.append(value);
    else cell.textContent = value;
  }
}

function renderRates() {
  const select = $("wash-form").elements.rate;
  const current = select.value;
  const agreed = $("wash-form").elements.price.value;
  const options = state.rates.filter(rate => !["rug", "rug washing"].includes(rate.name.toLowerCase()))
    .map(rate => new Option(rate.name, rate.id));
  select.replaceChildren(...options, new Option("Rug", "rug-washing"));
  if ([...select.options].some(option => option.value === current)) select.value = current;
  setPrice();
  if (current === "rug-washing") $("wash-form").elements.price.value = agreed;
}

function setPrice() {
  const form = $("wash-form");
  const rug = form.elements.rate.value === "rug-washing";
  const rate = state?.rates.find(item => item.id === form.elements.rate.value);
  form.elements.price.readOnly = !rug;
  form.elements.price.value = rug ? "" : rate ? String(rate.priceMinor / 100) : "";
}

function handoverFor(target, key) {
  return target.handovers[key] ??= { day: key, cashMinor: 0, nonCashMinor: 0, tillCostsMinor: 0, submitted: null };
}

function renderHandover() {
  const filter = $("handover-filter").value;
  const today = dateKey(Date.now());
  const shift = (key, offset) => dateKey(new Date(`${key}T12:00:00+01:00`).getTime() + offset * 86_400_000);
  const choices = $("handover-days");
  choices.replaceChildren();
  choices.hidden = filter === "today" || filter === "yesterday";
  if (choices.hidden) {
    $("handover-day").value = filter === "today" ? today : shift(today, -1);
  } else {
    const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
    const mondayOffset = (weekday + 6) % 7;
    const range = filter === "lastWeek" ? { from: shift(today, -mondayOffset - 7), to: shift(today, -mondayOffset - 1) }
      : filter === "month" ? { from: `${today.slice(0, 7)}-01`, to: today } : customHandoverRange;
    const dates = range ? Object.keys(state.handovers).filter(date => date >= range.from && date <= range.to).sort().reverse() : [];
    if (!dates.includes($("handover-day").value)) $("handover-day").value = dates[0] ?? "";
    for (const date of dates) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = date;
      button.setAttribute("aria-pressed", String(date === $("handover-day").value));
      button.addEventListener("click", () => { $("handover-day").value = date; renderHandover(); });
      choices.append(button);
    }
  }
  const key = $("handover-day").value;
  const totals = state.handovers[key];
  $("handover-rows").replaceChildren();
  $("handover-form").hidden = !totals || !!totals.submitted?.confirmedAt;
  if (!totals) { $("handover-status").textContent = "There is no local activity for this date."; return; }
  const expected = Math.max(0, totals.cashMinor - totals.tillCostsMinor);
  [
    ["Cash received", amount(totals.cashMinor)], ["Transfer and POS", amount(totals.nonCashMinor)],
    ["Purchases paid from till", amount(totals.tillCostsMinor)], ["Cash to hand over", amount(expected)],
  ].forEach(values => tableRow("handover-rows", values));
  $("handover-status").textContent = "";
  if (totals.submitted) {
    tableRow("handover-rows", ["Cash counted", amount(totals.submitted.countedMinor)]);
    if (totals.submitted.receivedMinor != null) tableRow("handover-rows", ["Cash received by manager", amount(totals.submitted.receivedMinor)]);
    $("handover-status").textContent = totals.submitted.confirmedAt ? "Confirmed" : "Awaiting manager confirmation";
  }
}

function render() {
  $("wash-rows").replaceChildren();
  const today = dateKey(Date.now());
  const jobs = state.jobs.filter(job => job.stage !== "COLLECTED" || job.balanceMinor > 0 || dateKey(job.createdAt) === today);
  if (!jobs.length) tableRow("wash-rows", ["No washes recorded.", "", ""]);
  for (const job of jobs) {
    const vehicle = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = job.vehicleType;
    vehicle.append(name);
    if (job.stage === "COLLECTED") {
      const done = document.createElement("small");
      done.textContent = "Done";
      vehicle.append(done);
    } else {
      const done = document.createElement("button");
      done.type = "button";
      done.textContent = "Mark done";
      done.addEventListener("click", () => void enqueue({ action: "FINISH_JOB", jobId: job.id, expectedStage: job.stage }, (next, _, __, jobId) => {
        next.jobs.find(item => item.id === jobId).stage = "COLLECTED";
      }));
      vehicle.append(document.createElement("br"), done);
    }
    const select = document.createElement("select");
    select.setAttribute("aria-label", `Payment for ${job.vehicleType} ${job.reference}`);
    const status = job.balanceMinor === 0 ? methods[job.payments.at(-1)?.method] ?? "Paid"
      : job.hasDebt ? "Debt" : job.balanceMinor < job.priceMinor ? "Part paid" : "Unpaid";
    select.append(new Option(status, ""));
    select.disabled = job.balanceMinor === 0;
    if (!select.disabled) for (const [key, label] of Object.entries(methods)) select.append(new Option(label, key));
    select.addEventListener("change", () => {
      if (select.value && canSave()) openPayment(job, select.value);
      select.value = "";
    });
    tableRow("wash-rows", [vehicle, amount(job.priceMinor), select]);
  }
  $("purchase-rows").replaceChildren();
  const purchases = state.purchases.filter(item => dateKey(item.recordedAt) === today);
  if (!purchases.length) tableRow("purchase-rows", ["No purchases today.", "", "", ""]);
  for (const purchase of purchases) tableRow("purchase-rows", [supplies[purchase.resource], purchase.litres, amount(purchase.costMinor ?? 0), purchase.paidFromTill ? "Yes" : "No"]);
  renderHandover();
  renderControls();
}

function openPayment(job, method) {
  const form = $("payment-form");
  form.reset();
  paymentTarget = { jobId: job.id, method };
  const debt = method === "DEBT";
  $("payment-heading").textContent = `${methods[method]} · ${job.vehicleType}`;
  $("money-fields").hidden = $("payment-confirmation").hidden = debt;
  $("debt-fields").hidden = !debt;
  form.elements.customer.required = form.elements.phone.required = debt;
  form.elements.amount.required = form.elements.confirmed.required = !debt;
  form.elements.amount.max = form.elements.amount.value = String(job.balanceMinor / 100);
  $("payment-confirmation").querySelector("span").textContent = method === "CASH" ? "Cash received" : method === "POS_CARD" ? "Terminal approved payment" : "Transfer receipt verified";
  form.hidden = false;
  (debt ? form.elements.customer : form.elements.amount).focus();
}

$("wash-form").elements.rate.addEventListener("change", setPrice);
$("add-wash").addEventListener("click", () => { $("wash-form").hidden = !$("wash-form").hidden; });
$("add-purchase").addEventListener("click", () => { $("purchase-form").hidden = !$("purchase-form").hidden; });
$("cancel-payment").addEventListener("click", () => { $("payment-form").hidden = true; paymentTarget = undefined; });
$("handover-filter").addEventListener("change", () => {
  $("handover-range").hidden = $("handover-filter").value !== "custom";
  renderHandover();
});
$("handover-range").addEventListener("submit", event => {
  event.preventDefault();
  const fields = new FormData(event.currentTarget);
  const from = fields.get("from"), to = fields.get("to");
  if (from > to || to > dateKey(Date.now())) return note("Choose a date range ending today or earlier.", true);
  customHandoverRange = { from, to };
  renderHandover();
});

$("wash-form").addEventListener("submit", async event => {
  event.preventDefault();
  const fields = new FormData(event.currentTarget);
  const rate = state.rates.find(item => item.id === fields.get("rate"));
  const rug = fields.get("rate") === "rug-washing";
  const price = rug ? minor(fields.get("price")) : rate?.priceMinor;
  if (!price || price > numberLimit) return note("Enter a valid price.", true);
  if (await enqueue({ action: "CREATE_JOB", rateId: rug ? "rug-washing" : rate.id, ...(rug ? { agreedPriceMinor: price } : {}) },
    (next, requestId, recordedAt) => {
      next.jobs.unshift({ id: `local:${requestId}`, reference: `Device ${requestId.slice(0, 6)}`, vehicleType: rug ? "Rug Washing" : rate.name,
        stage: "QUEUED", createdAt: recordedAt, priceMinor: price, balanceMinor: price, payments: [], hasDebt: false });
    })) $("wash-form").hidden = true;
});

$("payment-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (!paymentTarget) return;
  const { jobId, method } = paymentTarget;
  const fields = new FormData(event.currentTarget);
  const job = state.jobs.find(item => item.id === jobId);
  if (!job || job.balanceMinor <= 0) return note("This wash has no balance to record.", true);
  let saved;
  if (method === "DEBT") {
    const name = String(fields.get("customer")).trim();
    const phone = String(fields.get("phone")).trim();
    if (name.length < 2 || !/^\+?[0-9 ()-]+$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, ""))) {
      return note("Enter the customer’s name and a valid phone number.", true);
    }
    saved = await enqueue({ action: "SAVE_DEBT", jobId, name, phone }, (next, _, __, mappedId) => {
      next.jobs.find(item => item.id === mappedId).hasDebt = true;
    });
  } else {
    const amountMinor = minor(fields.get("amount"));
    if (!amountMinor || amountMinor > job.balanceMinor || !fields.has("confirmed")) return note("Confirm receipt and enter an amount within the balance.", true);
    saved = await enqueue({ action: "PAY_JOB", jobId, method, amountMinor, confirmed: true, reference: fields.get("reference") || undefined },
      (next, _, recordedAt, mappedId) => {
        const target = next.jobs.find(item => item.id === mappedId);
        target.balanceMinor -= amountMinor;
        target.payments.push({ method, amountMinor, paidAt: recordedAt });
        handoverFor(next, dateKey(recordedAt))[method === "CASH" ? "cashMinor" : "nonCashMinor"] += amountMinor;
      });
  }
  if (saved) { $("payment-form").hidden = true; paymentTarget = undefined; }
});

$("purchase-form").addEventListener("submit", async event => {
  event.preventDefault();
  const fields = new FormData(event.currentTarget);
  const form = event.currentTarget;
  const resource = fields.get("resource"), litres = Number(fields.get("litres")), costMinor = minor(fields.get("cost"));
  const paidFromTill = fields.get("till") === "yes";
  if (await enqueue({ action: "RECORD_STOCK", type: "PURCHASE", resource, litres, costMinor, paidFromTill },
    (next, _, recordedAt) => {
      next.purchases.unshift({ resource, litres, costMinor, paidFromTill, recordedAt });
      const register = handoverFor(next, dateKey(recordedAt));
      if (paidFromTill) register.tillCostsMinor += costMinor;
    })) { form.reset(); form.hidden = true; }
});

$("restock-form").addEventListener("submit", event => {
  event.preventDefault();
  void enqueue({ action: "REQUEST_RESTOCK", resource: new FormData(event.currentTarget).get("resource") }, () => {});
});

$("handover-form").addEventListener("submit", async event => {
  event.preventDefault();
  const key = $("handover-day").value;
  const totals = state.handovers[key];
  if (!totals || totals.submitted?.confirmedAt) return;
  const countedMinor = minor(new FormData(event.currentTarget).get("cash"));
  const form = event.currentTarget;
  const expectedMinor = totals.cashMinor - totals.tillCostsMinor;
  if (await enqueue({ action: "SUBMIT_HANDOVER", day: key, countedMinor, expectedMinor }, next => {
    handoverFor(next, key).submitted = { countedMinor, confirmedAt: null };
  })) form.reset();
});

const registerTabs = [...document.querySelectorAll("[data-tab]")];
let registerPage = 0;

function goToPage(index) {
  if (index < 0 || index >= registerTabs.length) return;
  registerPage = index;
  registerTabs.forEach((tab, tabIndex) => {
    const active = index === tabIndex;
    if (active) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
    $(tab.dataset.tab).hidden = !active;
  });
  $("previous-page").disabled = index === 0;
  $("next-page").disabled = index === registerTabs.length - 1;
}

registerTabs.forEach((tab, index) => tab.addEventListener("click", () => goToPage(index)));
$("previous-page").addEventListener("click", () => goToPage(registerPage - 1));
$("next-page").addEventListener("click", () => goToPage(registerPage + 1));
$("sync").addEventListener("click", () => { if (navigator.onLine) void sync(true); else note("Offline. Entries stay on this device until the connection returns."); });
$("review").addEventListener("click", () => void reviewHandover());
$("lock").addEventListener("click", () => {
  if (saving || syncing) return;
  localKey = null;
  deviceCredential = undefined;
  state = null;
  paymentTarget = undefined;
  for (const id of ["wash-rows", "purchase-rows", "handover-rows"]) $(id).replaceChildren();
  for (const id of ["wash-form", "payment-form", "purchase-form", "handover-form"]) $(id).reset();
  $("payment-heading").textContent = "";
  $("register").hidden = true;
  $("locked").hidden = false;
  releaseTab?.();
  releaseTab = undefined;
  deviceState();
  renderControls();
  note("Register locked.");
});
window.addEventListener("online", () => { renderControls(); void sync(true); });
window.addEventListener("offline", renderControls);
window.setInterval(() => { if (state?.queue.length && !blockedHandover) void sync(); }, 20000);

try {
  if (document.referrer) {
    const from = new URL(document.referrer);
    if (from.origin === location.origin && from.pathname === "/car-wash/login") {
      $("setup-back").href = "/car-wash/login";
      $("setup-back").lastChild.textContent = " Back to sign-in";
    }
  }
  deviceState();
  renderControls();
  if ("serviceWorker" in navigator) {
    void navigator.serviceWorker.register("/car-wash/offline-sw.js", { scope: "/car-wash" })
      .catch(() => note("Could not prepare offline opening. Keep this tab open and check browser settings.", true));
  } else note("This browser cannot reopen the register offline.", true);
} catch {
  $("unlock-button").disabled = true;
  note("This device cannot access local browser storage.", true);
}
