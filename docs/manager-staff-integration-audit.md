# Manager–Staff Operational Integration Audit

**Audit date:** 3 November 2026  
**Scope:** Existing `/staff`, `/manager`, and `/owner` application code, Prisma schema and migrations, authentication, authorization, API routes, operational write paths, manager projections, offline handling, and automated tests.  
**Change constraint:** This audit did not modify application behavior, database schema, permissions, or data.

## Evidence and confidence

- **Confirmed from repository** means the behavior is directly visible in checked-in source, schema, migrations, or tests.
- **Test-backed** means an existing automated test exercised that behavior during this audit.
- **Unverified in the deployed database** means the repository contains the structure, but the live database and its migration/data state were not inspected.
- **Assumption / business decision** is explicitly labelled and must not be treated as an implemented fact.

The command `npm test` passed **19 test files / 101 tests**. `npx prisma migrate status` could not connect because `DATABASE_URL` is not available in this workspace. Consequently, migration application, production rows, production role grants, and production data quality remain unverified. No production data was queried.

## 1. Verified architecture summary

### Application

- Next.js **16.4.1** App Router, React **19.1.1**, NextAuth **5 beta**, Prisma **6.19**, PostgreSQL, Zod, bcrypt and JOSE (`package.json`).
- The three portals are route groups within one application:
  - staff: `src/app/staff/**`
  - manager: `src/app/manager/**`
  - owner: `src/app/owner/**`
- A single Prisma schema is used for all portals (`prisma/schema.prisma`). Manager pages generally project the same operational records created by staff; there is no separate manager transaction store.
- Manager pages are server-rendered through page-specific loaders such as `src/lib/manager-orders.ts`. Most manager components are read-only workspaces; many displayed supervisory controls are deliberately `disabled` and have no mutation API.
- Staff pages use server loaders plus protected mutation routes under `src/app/api/staff/**`. The current redesign relies on a shared POS login plus short-lived, individual employee verification for protected actions.
- “Live” behavior is polling, not push/realtime: staff pages refresh around every 20 seconds and pending offline orders retry around every 30 seconds (`src/components/StaffRedesignUI.tsx`, `src/components/StaffPendingSync.tsx`). No WebSocket, SSE or database realtime subscription was found.

### Persistence model

Confirmed first-class operational records include:

- `User`, `UserOutlet`, `Shift`
- `RoomType`, `Room`, `Guest`, `Reservation`
- `DiningTable`
- `Product`, `Order`, `OrderItem`
- `VarianceCase`
- `Payment`, `Refund`, `Reconciliation`, `CashMovement`
- `LaundryOrder`
- `Hall`, `HallBooking`, `HallPayment`
- `InventoryItem`, `StockMovement`, `Supplier`, `GoodsReceipt`, `GoodsReceiptItem`, `PurchaseOrder`, `PurchaseOrderItem`, `ApprovalHistory`
- `Notification`, `AuditLog`

Production updates, service events, handover requests, corrections, cancellation requests, notes and several guest follow-up concepts are primarily represented as `AuditLog` and `Notification` rows rather than dedicated stateful records. This permits traceability but makes workflow state inference dependent on strings and “latest matching event” queries.

No first-class models were found for registered devices, terminal sessions, service handovers, drink-production batches, operational tasks, guest issues, debt cases, offline submissions, file attachments, or export jobs.

### Migrations

The repository contains migrations for the operational core, products, money control, receiving, purchasing, approval history, laundry, hall rental, staff shift/duty, staff order details, variance cases, shift close and the staff redesign (`prisma/migrations/**`).

The migrations contain foreign keys, unique idempotency keys and useful indexes. They do **not** contain row-level security policies, database grants/revokes for portal roles, an exclusion constraint for overlapping hall bookings, a constraint enforcing exactly one hall, or a constraint enforcing the fixed 19-room mix.

### Seed behavior

`prisma/seed.ts` creates/upserts one property, four outlets and an owner account. It intentionally creates no transactional sample data. It does not create the 19 rooms, the room-type mix, the single hall, payment-point identities, manager account, staff accounts, terminal registrations or permissions.

## 2. Identity and access findings

### Confirmed strengths

1. **Portal role gates exist.** The manager layout accepts only active `OWNER` or `MANAGER` users; the owner layout is separately protected. Staff POS login is restricted to accounts with `pos.login` whose `staffId` is exactly `RCP-01`, `IBR-01`, or `LNG-01` (`auth.ts`, `src/app/manager/(protected)/layout.tsx`).
2. **Exactly three POS login identifiers are encoded.** Terminal rules also map Reception, Indoor Bar and Lounge to their corresponding payment points (`auth.ts`, `src/lib/staff-service-rules.ts`).
3. **Individual staff verification exists.** A protected action can require employee ID/password and receives a 10-minute signed token bound to purpose, employee, shift, device, POS account and property (`src/app/api/staff/verification/route.ts`). POS-centre accounts cannot be used as the employee identity.
4. **Verification is rechecked at write time.** `src/lib/staff-service-actor.ts` verifies the signature, purpose, POS account, property, device, employee permission, assigned outlet/duty and active shift.
5. **Single-use verification is used by the main redesign writes.** The verification token identifier is recorded in audit metadata and rejected when already consumed.
6. **Original order attribution is preserved in current redesign flows.** `Order.staffId` is set from the verified ordering employee. Payments record the cashier separately, and service/handover events do not rewrite `Order.staffId`.
7. **Cash handover self-verification is blocked.** The personal API requires an independently verified manager and refuses confirmation where manager and submitting cashier are the same (`src/app/api/staff/personal/route.ts`, `src/lib/staff-cash-policy.ts`). This is test-backed.

### Authorization gaps

1. **Critical: owner financial dashboard API is authenticated but not owner-authorized.** `GET /api/dashboard` accepts any authenticated session and returns `getDashboardData`, which includes total sales, prior sales, outlet sales, payment-method totals, recent transaction amounts and reconciliation values (`src/app/api/dashboard/route.ts`, `src/lib/dashboard.ts`). A manager or POS account could call it directly.
2. **Critical: inventory receiving APIs do not enforce owner or manager-safe scopes.** `/api/inventory/receipts` uses a helper named `owner()` but does not select or check the role. Any active authenticated account can receive stock and can read purchase costs, selling prices and catalog prices (`src/app/api/inventory/receipts/route.ts`). This violates both manager financial boundaries and individual staff verification rules.
3. **Critical: purchase-order APIs do not enforce an owner role.** `/api/purchasing/orders` accepts any active authenticated account, exposes `totalMinor`, accepts estimated unit costs and creates/submits purchase orders (`src/app/api/purchasing/orders/route.ts`). Final approval is owner-checked in `/api/approvals`, but request creation and financial payload exposure are not safely scoped.
4. **Critical: cash movement creation is not role/permission gated.** `/api/money/movements` accepts an active authenticated user and can create deposits, transfers, withdrawals and their amounts (`src/app/api/money/movements/route.ts`).
5. **High: legacy POS sale creation is too broad.** `/api/pos/catalog` exposes item prices to any active authenticated account, and `/api/pos/sales` creates completed sales and payments without the redesign’s individual employee verification and terminal/duty enforcement (`src/app/api/pos/catalog/route.ts`, `src/app/api/pos/sales/route.ts`).
6. **High: payment verification is role-based but not task-assignment based.** `/api/money/payments` allows any active owner/manager to verify or settle any property payment, exposes no assignment check, and permits `SETTLE`, which is broader than specifically delegated handover verification (`src/app/api/money/payments/route.ts`).
7. **High: manager access is coarse.** The manager layout grants every manager every manager route. Manager loaders check `OWNER/MANAGER`, but there are no page/action-specific manager permissions or assignment scopes.
8. **High: notification content can bypass financial projections.** `/api/notifications` returns title/body verbatim to any user with `notifications:read`. Current writers place purchase-order amounts and outstanding-balance amounts/contact details in notification bodies. If a manager has that permission, hidden data can be exposed (`src/app/api/notifications/route.ts`, staff reception and purchasing routes).
9. **Medium: legacy staff actions coexist with verified redesign APIs.** Separate server actions in `src/app/actions/staff-shift.ts`, `src/app/actions/staff-clarifications.ts` and related legacy files do not consistently use the new individual verification service. Their semantics also differ from the redesign flow. They should be retired or brought under one policy boundary.
10. **Medium: Google login provisions an owner automatically.** A verified Google account is upserted as `OWNER` into a demo property (`auth.ts`). Whether this is intentional for production is unverified and should be environment-restricted.

There is no evidence of database-level row-level security. Enforcement currently depends on application code; therefore every API, server action, server component, export and notification query must enforce an explicit policy.

## 3. Fixed business-rule coverage

| Rule | Repository status | Evidence / gap |
|---|---|---|
| Three payment points only | **Partially enforced** | Staff portal login and `terminalRules` encode `RCP-01`, `IBR-01`, `LNG-01`. There is no terminal/device registration table or database constraint, and legacy APIs can bypass these checks. |
| Indoor Bar has no tables; Lounge uses tables | **Enforced in staff order route** | `src/app/api/staff/orders/route.ts` rejects a table outside Lounge and requires one for Lounge. Existing database data was not verified. |
| 19 rooms: 8 Standard, 10 Executive, 1 Suite | **UI expectation only / not database-enforced** | Room and type models exist; no seed or database constraint establishes the count/mix. Manager room data is read from actual rows. |
| One hall; manager controls booking | **Not fully enforced** | Hall models exist but multiple halls are allowed. Staff `HALL` service flow can create bookings. Manager hall controls are disabled. |
| All food routes to Kitchen; drink records separated | **Partially enforced** | Order items have destinations and staff order validation routes food to Kitchen and drinks away from Kitchen using `isDrinkItem`. Drink classification is name/category heuristic; production is stored in audit JSON, not independent first-class kitchen/bar/lounge production records. |
| Protected staff action identifies employee | **Strong in redesign routes; bypasses remain** | Verification actor is strong and test-backed. Legacy POS sales, receiving, purchasing and some server actions do not use it. |
| Original ordering attribution is permanent | **Implemented in reviewed redesign writes** | Order creator remains `Order.staffId`; service/payment actors are separate. No database trigger prevents a future update to `staffId`. |
| Orders, production and payments independent and linked | **Partially implemented** | Orders/payments are first-class and linked. Production/service evidence is mainly `AuditLog`, weakening state validation and querying. |
| Corrections/explanations/sensitive changes traceable | **Partially implemented** | Requests and responses are appended to audit/notification records; no silent-delete path was found in reviewed redesign routes. No immutable database policy or complete audit-hash implementation was confirmed. |
| Walk-in customer details optional when settled | **Implemented in order flow** | Guest is optional for walk-in orders. Reservation/hall data has separate required fields. Actual debt is currently a notification/audit request, not a dedicated debt record. |

## 4. Existing staff-to-manager workflow mapping

| Staff source/workflow | Authoritative records today | Manager consumers | Current integration |
|---|---|---|---|
| New Order / Orders | `Order`, `OrderItem`, staff `AuditLog` events | Dashboard, Orders & Service, Kitchen, Bar & Lounge, Reports, Audit | Shared records are read directly. Manager actions are mostly absent. |
| Kitchen Board | `OrderItem.destination`, production quantities in `AuditLog`, `VarianceCase` | Kitchen Oversight, Clarifications, Reports, Audit | Visible, but production state is inferred from audit JSON and strings. |
| Indoor Bar Service | Orders + audit production/service events + inventory | Orders, Bar & Lounge, Reports, Audit | Shared visibility exists. Separate drink-production ledger is missing. |
| Lounge Service | Orders, `DiningTable`, audit production/service/handover events | Orders, Bar & Lounge, Reports, Audit | Shared visibility exists. Handover is a request/event rather than a stateful assignment. |
| Reception / Rooms | `Guest`, `Reservation`, `Room`, related orders/payments, audit events | Dashboard, Rooms & Reservations, Guest Follow-up, Reports, Audit | Real records feed manager pages. Manager room actions and first-class guest requests are missing. |
| Laundry | `LaundryOrder`, audit events | Dashboard, Laundry Oversight, Guest Follow-up, Reports, Audit | Real records feed the page. Manager assignment/incident actions are missing. Laundry creation is disabled in the redesign due to missing catalogue; legacy data may still exist. |
| Hall Services | `Hall`, `HallBooking`, `HallPayment`, audit setup events, linked hall orders | Dashboard, Hall Bookings, Reports, Audit | Shared reads exist, but manager cannot create/edit/assign through manager UI; staff can create bookings contrary to the stated rule. |
| POS & Payments | `Payment`, `Shift`, `Reconciliation`, audit events | Orders settlement status, Rooms clearance, Hall clearance, Cash Handovers, Audit | Status projections exist. Broad money APIs and legacy sale path violate the intended boundary. |
| Debtors | Outstanding-balance request in `Notification` + `AuditLog` | Guest Issues & Debt Follow-up, Audit | No first-class debt/follow-up case; manager page derives cases from audit text. Amount/contact may leak through notifications. |
| Clarifications | `VarianceCase`, staff response fields, `AuditLog` | Clarifications & Approvals, Dashboard, Audit | Real variance cases feed manager. Manager resolution/escalation actions are missing. |
| My Shift | `Shift`, `Payment`, audit events | Staff & Shifts, Cash Handovers, Dashboard, Audit | Shared records exist; cash receipt action works only through staff personal API, not the dedicated manager workspace. |
| Profile / Settings | `User`, shift/audit; browser local storage for several preferences | Manager Profile/Settings are separate manager identity views | Not an operational staff-to-manager workflow. Device/session inventory is not persisted. |

## 5. Manager page implementation status

Status definitions:

- **Connected:** reads authoritative shared records and the page’s principal intended workflow is usable.
- **Partially connected:** reads real shared records, but important displayed actions/state are missing, inferred, or disconnected.
- **UI only:** primarily browser/UI state or placeholders without the promised backend workflow.
- **Missing:** route or required workflow absent.

No manager page is classified as fully **Connected** end-to-end because the manager supervisory mutations are generally not implemented and the authorization boundary is not yet safe. Several are useful connected read views.

| # | Manager page | Staff records that should feed it | Current source | Status | Confirmed gaps |
|---:|---|---|---|---|---|
| 1 | Operations Dashboard | shifts, orders, rooms/reservations, laundry, hall, stock, variances, audit | `src/lib/manager-dashboard.ts` | **Partially connected** | Real aggregate reads; no attention-queue action workflow; polling wording says “live”; audit descriptions may contain sensitive text. |
| 2 | Orders & Service | orders/items, production/service/handover/payment status | `src/lib/manager-orders.ts` | **Partially connected** | Real records; assign, priority, explanation and cancellation controls disabled; current server event model is audit-derived. |
| 3 | Rooms & Reservations | rooms, reservations, guests, linked order clearance | `src/lib/manager-rooms.ts` | **Partially connected** | Real records and computed clearance status; assign/change/housekeeping/request/checkout disabled; no first-class guest-request record. `manager/reservations` re-exports the owner page and is an inconsistent extra route. |
| 4 | Kitchen Oversight | kitchen-destination items, production events, variances | `src/lib/manager-kitchen.ts` | **Partially connected** | Real order/audit data; priority/station/explanation/history review actions disabled; quantities are audit JSON, not durable production rows. |
| 5 | Indoor Bar & Lounge | outlet orders, tables, production events, stock | `src/lib/manager-bar-lounge.ts` | **Partially connected** | Real reads; assignment/handover/priority/clarification/cancellation disabled; bar table filtering relies on display data; no first-class drink production/handovers. |
| 6 | Laundry Oversight | laundry orders and events | `src/lib/manager-laundry.ts` | **Partially connected** | Real reads; assignment, incident, adjustment and follow-up actions disabled; staff redesign cannot create new laundry work. |
| 7 | Hall Bookings | hall bookings/payments, setup audit events, event orders | `src/lib/manager-hall.ts` | **Partially connected** | Real reads and app-level conflict display; all booking/assignment actions disabled; staff can create bookings; no DB overlap/single-hall constraint. |
| 8 | Inventory & Receiving | inventory, movements, receipts, pending POs | `src/lib/manager-inventory.ts` | **Partially connected** | Quantity-only manager projection is good; counts/transfers/adjustments/receipt confirmation disabled. Separate shared receipt API leaks costs and permits unsafe writes. |
| 9 | Purchase Requests | POs/items/approvals/suppliers/stock | `src/lib/manager-purchase-requests.ts` | **Partially connected** | Manager projection omits costs; new/send/withdraw/clarify disabled. Shared purchasing API exposes totals/cost entry and lacks role enforcement. |
| 10 | Staff, Duties & Shifts | users, assignments, shifts, handovers, audit | `src/lib/manager-staff.ts` | **Partially connected** | Real monitoring; duty assignment/reassignment/handover actions disabled; scheduling is inferred from shift rows rather than a schedule model. |
| 11 | Cash Handovers | submitted shifts, verification audit | `src/lib/manager-cash-handovers.ts` | **Partially connected** | Correct task-level amount display and read projection. Dedicated manager controls disabled; working confirmation exists elsewhere in `/api/staff/personal`, creating a disconnected experience. |
| 12 | Clarifications & Approvals | variance cases, explanations, audit | `src/lib/manager-clarifications.ts` | **Partially connected** | Real cases; manager decision, evidence, escalation and routine approval actions disabled. Legacy clarification action requires consolidation. |
| 13 | Guest Issues & Debt Follow-up | guest issue/debt/follow-up records, reservation/order links | `src/lib/manager-guest-followup.ts` | **Partially connected** | Synthesized from audit text rather than dedicated records; actions disabled; contact is loaded then masked client-side, not omitted server-side; debt balances are absent from this projection but can leak via notifications. |
| 14 | Operational Reports | orders, rooms, laundry, hall, stock, shifts, variances | `src/lib/manager-operational-reports.ts` | **Partially connected** | Real operational aggregates and no direct monetary fields; date controls do not re-query; prepared currently equals completed/served quantities; export and follow-up actions disabled. |
| 15 | Operational Audit Trail | audit events | `src/lib/manager-audit.ts` | **Partially connected** | Real logs; key-based JSON sanitization exists, but free-text descriptions are unsanitized. Module-name filtering is not a policy boundary. Export/linked-record actions disabled. Hash presence is displayed as integrity but generation/verification was not confirmed. |
| 16 | Profile | manager user, active shift, own audit activity | `src/lib/manager-profile.ts` | **Partially connected** | Real identity/activity read; password, PIN, MFA, session and sign-out controls disabled; device/session inventory not persisted. |
| 17 | Settings | manager profile plus browser preferences | `src/components/ManagerSettingsWorkspace.tsx` | **UI only** | Preferences are local storage/browser state. Sync status is inferred from `navigator.onLine`; pending is hard-coded zero. Security/session controls are disabled. |

## 6. Financial-exposure findings

### Current manager-safe projections

The dedicated manager loaders generally select only operational quantities/statuses. Notable good patterns are:

- manager inventory omits costs and valuation;
- manager purchase requests omit unit costs and totals;
- manager orders return payment status rather than order totals;
- manager rooms returns only `CLEARED` / `CLEARANCE_PENDING` despite computing against linked financial rows on the server;
- hall returns clearance status rather than payment amounts;
- operational reports do not return monetary aggregates;
- cash handovers expose exact amounts only for the handover records in scope.

These are application-level DTO choices, not a complete security boundary.

### Exposure paths requiring remediation before broader integration

1. `/api/dashboard` returns property-wide sales and payment aggregates to any authenticated account.
2. `/api/inventory/receipts` returns prices/cost inputs and permits stock/cost changes without a role or individual actor policy.
3. `/api/purchasing/orders` returns totals and accepts cost details without an owner-safe or manager-safe policy.
4. `/api/money/movements` permits financial mutations without explicit financial permission.
5. `/api/pos/catalog` and `/api/pos/sales` bypass duty/terminal/employee verification and can expose prices/create completed sales.
6. `/api/money/payments` authorizes by broad manager role rather than assigned verification task.
7. Notifications contain unstructured amounts and contact details and can be returned verbatim.
8. Audit `before`, `after` and module/action filters are sanitized in one manager loader, but `description` is not. Other manager loaders return audit descriptions directly.
9. There is no evidence of manager-safe database views, stored procedures, row-level security, separate DB roles, export policy, attachment policy or cache partitioning. No attachment/export backend was found, so those controls are **missing**, not verified safe.
10. Several owner financial libraries (`src/lib/dashboard.ts`, `src/lib/reports.ts`, `src/lib/money.ts`, `src/lib/sales.ts`) authenticate and locate a property but do not independently assert `OWNER`. They are safe only when every caller is correctly protected; `/api/dashboard` demonstrates that this assumption already fails.

## 7. Data integrity, concurrency and synchronization gaps

### Confirmed strengths

- Unique idempotency keys exist for orders, payments, stock movements, goods receipts, purchase orders and cash movements.
- Main staff order creation validates the verified actor, active shift, service location, referenced room/hall/table, product routing and property ownership inside a serializable transaction.
- Payment amount is calculated against server-side order balance. Tests cover overpayment prevention and separate cashier/original-staff attribution.
- Room checkout checks linked unpaid orders rather than accepting a client-supplied clearance flag.
- Audit creation is usually in the same transaction as the corresponding write.
- Completed/correction flows generally append requests/events rather than deleting the original order.

### Gaps

1. **No formal operational state machines.** Order/service/production stages are often inferred from audit actions and descriptions. Invalid or conflicting transitions are hard to prevent centrally.
2. **Production is not independently durable enough.** Kitchen and drink quantities are JSON in `AuditLog`; they lack dedicated versioning, uniqueness and transition constraints. Variance creation covers certain extras/over-production but not every reject/remake/waste mismatch.
3. **Hall overlap is race-prone.** Application checks exist, but no PostgreSQL exclusion constraint prevents two concurrent overlapping confirmations. More than one hall can be active.
4. **Room overlap/version use is incomplete.** `Room.version` exists, but reviewed reservation/assignment writes do not consistently use compare-and-swap. The reservation date index does not prevent overlapping reservations.
5. **Inventory concurrency is incomplete.** `InventoryItem.version` exists but most updates do not use an expected version. Legacy POS sale inventory deduction reads then updates without an explicit serializable isolation level.
6. **Offline support is browser-only and order-only.** IndexedDB retains pending orders and periodically retries them. The server has no offline submission registry, signed sequence, conflict record or per-device recovery cursor. A shift-close request supplies pending count from the client, which the server cannot independently verify.
7. **Missed-update recovery is polling refresh.** There is no event cursor, replay protocol or durable subscription. A refresh refetches current views but does not prove every intermediate event was observed.
8. **No registered-device model.** Device IDs are browser-generated local values. A shared POS identity identifies an account/terminal convention, but terminal registration and device revocation are not persisted.
9. **Audit integrity is incomplete.** Schema fields `hash` and `previousHash` exist; the reviewed writers generally do not populate them, and no chain verification job was found.
10. **Legacy and redesign write paths diverge.** Multiple shift/order/clarification/POS flows use different authentication, statuses and audit conventions.
11. **Guest/debt follow-up lacks a source of truth.** Outstanding balances and issues are inferred from notifications/audit. Assignment, contact attempts, promises, due dates and resolution are not a constrained workflow.
12. **Operational tasks are not first-class.** Hall setup, housekeeping, manager attention items and duty changes are inferred or absent, preventing reliable assignment and completion tracking.
13. **Fixed property configuration is not enforced.** The 19-room mix and single-hall rule are neither seeded nor constrained. Production data remains unverified.

## 8. Ordered implementation plan

Each phase is intentionally small and reviewable. Extend the existing `Order`, `Reservation`, `LaundryOrder`, `HallBooking`, inventory, shift and audit records; do not copy staff transactions into manager-specific tables.

### Phase 0 — Close authorization and financial-data escape paths

1. Introduce centralized server-side policy helpers for owner, manager, verified staff actor, assigned cash-verifier and manager-safe projection.
2. Protect or remove broad shared endpoints:
   - owner-only financial dashboard/reports/money/sales endpoints;
   - role- and permission-scope receiving/purchasing endpoints;
   - verified employee + terminal/duty requirements for POS writes;
   - assigned-case requirement for manager payment/cash verification.
3. Split notification payloads into audience-safe operational text and restricted financial detail, or query through audience-specific DTOs.
4. Apply structured audit redaction to descriptions and metadata at the server boundary. Do not rely on module name or UI hiding.
5. Add negative authorization tests for manager direct API calls and POS-account bypass attempts.

**Acceptance checks**

- A manager request to owner dashboard, reports, money, sales, cost/valuation and unrestricted payment endpoints receives `403` with no sensitive payload.
- A manager inventory/purchase response contains quantities/status only and no cost, price, total, revenue, profit or valuation fields.
- POS-centre credentials alone cannot create a protected operational or financial record; a valid, purpose-bound employee verification is required.
- A manager can see an assigned cash handover amount but cannot enumerate unrelated payment/debt balances.
- Notification, audit, export and error responses pass automated sensitive-field and free-text tests.
- Owner workflows continue to pass regression tests.

### Phase 1 — Unify identity, terminal and write-path enforcement

1. Make the verified actor service the only protected staff write entry point.
2. Retire or adapt legacy POS sales, staff shift, clarification and duplicate order actions.
3. Add persisted registered terminals/devices for `RCP-01`, `IBR-01`, `LNG-01`, with revocation and property binding. Keep employee identity separate.
4. Define one shift lifecycle and one cash-close lifecycle.
5. Add a database guard or application invariant preventing changes to original `Order.staffId` after creation.

**Acceptance checks**

- Every protected write audit event contains employee, shift, terminal/POS account, device, purpose and verification ID.
- Shared POS accounts never appear as the responsible employee.
- Original ordering staff remains unchanged through service, handover, import, payment and correction scenarios.
- Duplicate verification IDs/idempotency keys return the original result and do not duplicate records.
- Revoked/unregistered devices and mismatched terminals are rejected.

### Phase 2 — Establish authoritative operational events and transitions

1. Add first-class production records for Kitchen, Indoor Bar drinks and Lounge drinks, linked to `OrderItem` and original order.
2. Add first-class service assignment/handover records and explicit status transitions.
3. Add constrained correction/cancellation requests and append-only resolution records.
4. Keep audit rows as the immutable narrative, not as the only source of operational state.
5. Add optimistic version checks and transactional transition helpers.

**Acceptance checks**

- Food from every source appears once on Kitchen Board and is linked back to the original order/item.
- Indoor Bar and Lounge drink production/stock records remain separate.
- Ordered, accepted, prepared, rejected, extra, remake, waste, collected and served quantities can be reconciled without parsing audit text.
- Handover changes the active assignee but never original staff attribution.
- Invalid, stale and concurrent transitions fail deterministically and create a traceable blocked event where appropriate.

### Phase 3 — Connect manager actions for orders, kitchen, bar/lounge and clarifications

1. Implement manager assignment, priority, explanation request, cancellation review and operational decision APIs against the new records.
2. Require manager identity, delegated permission, reason and expected record version.
3. Preserve staff evidence and append manager decisions; never overwrite original production/service records.

**Acceptance checks**

- Actions on manager pages are enabled only when authorized and valid for the current state.
- Staff receive assignments/requests on their existing pages.
- Concurrent edits produce a refresh/conflict response, not a silent overwrite.
- Financial consequences automatically require a separate owner workflow without leaking financial detail to the manager.

### Phase 4 — Rooms, laundry, hall and operational task integration

1. Add a general operational task/assignment model for housekeeping, guest requests, laundry follow-up and hall setup/service.
2. Connect manager room, laundry and hall actions to these tasks.
3. Move hall booking create/edit/control to manager policy; staff only execute assigned event tasks.
4. Enforce one active hall and non-overlapping confirmed/tentative bookings at the database level.
5. Add a controlled property-configuration migration/data check for exactly 19 rooms with 8 Standard, 10 Executive and 1 Suite.

**Acceptance checks**

- Production configuration reports exactly the required room mix and one hall before deployment completes.
- Manager can create/manage a hall booking; staff cannot create bookings but can complete assigned setup/service tasks.
- Concurrent overlapping hall confirmations cannot both commit.
- Room readiness, housekeeping, maintenance, laundry and guest requests have accountable assignees and complete histories.
- Checkout exposes only clearance status to managers and never bill totals.

### Phase 5 — Inventory, receiving and purchase-request workflow

1. Create manager-safe quantity-only receiving/count/transfer/adjustment APIs.
2. Keep supplier contacts and operational quantities available; isolate costs, valuation and expenditure approval in owner-only DTOs/actions.
3. Connect purchase request creation/submission/withdrawal/clarification while reserving financial approval for owner.
4. Use inventory versions and transactional stock movement posting.

**Acceptance checks**

- Manager can count, receive and report discrepancies without receiving cost/valuation fields in any response, log or attachment.
- Every quantity change has one stock movement, actor, source reference and audit event in the same transaction.
- A stale count/receipt cannot overwrite a newer quantity.
- Manager can submit quantities/justification; only owner can approve expenditure.

### Phase 6 — Cash handovers and guest/debt follow-up

1. Connect the dedicated manager cash page to the existing verified personal handover service, then move it behind an assigned-handover API.
2. Add first-class guest issue and debt follow-up cases linked to reservation/order/payment source records.
3. Separate debt status/reference/contact workflow from restricted balance data.
4. Store contact access as permission-gated, audited server retrieval; do not send full contact then mask in the browser.

**Acceptance checks**

- Submitter cannot receive or verify their own handover, including when holding multiple roles.
- Exact amounts are returned only for a specifically assigned verification and disappear after authorization is removed.
- Guest issue notes are append-only and attributed.
- Ordinary settled walk-ins require no customer identity; a genuine debt case requires the configured contact fields.
- Refund, discount, extension, write-off and balance-adjustment decisions cannot be completed by a manager.

### Phase 7 — Reliable sync, reporting, audit and exports

1. Replace “live” claims with either true event delivery/replay or clearly documented polling behavior.
2. Add a server-side offline submission registry with idempotency, device/employee binding, state, conflict outcome and replay cursor.
3. Add filtered operational export services with the same DTO/policy boundary as screens.
4. Complete and verify the audit hash chain, or remove the unverified “integrity verified” claim until implemented.
5. Add monitoring for failed imports, duplicate attempts, blocked actions and stale clients.

**Acceptance checks**

- Reconnect from a recorded cursor recovers missed updates without duplicates.
- Offline replay preserves original employee/time/device attribution and records conflicts without overwriting evidence.
- Operational exports contain no financial fields, sensitive notification bodies, attachments or hidden metadata.
- Audit chain verification detects altered/missing events in a test fixture.
- Manager report ranges re-query the server and reconcile to authoritative operational records.

### Phase 8 — Profile, settings and session controls

1. Persist and expose only the manager’s own active sessions/devices.
2. Implement password/PIN/MFA/session revocation through dedicated verified account-security routes.
3. Keep role, permissions, POS registration and financial configuration immutable from manager settings.

**Acceptance checks**

- Manager can manage only their own credentials/sessions.
- Permission/role/POS changes are impossible through manager routes and direct APIs.
- Settings accurately distinguish local preferences from server-synchronized controls.

## 9. Decisions genuinely requiring business clarification

These are not blockers for Phase 0, but are needed before their related feature phases:

1. **Manager operational authority matrix:** Which managers may assign/reassign staff, change priority, confirm receipt, resolve a clarification, or manage a booking? Is authority property-wide, shift-based, department-based, or explicitly assigned per case?
2. **Hall booking clearance:** May a manager create/tentatively hold a booking before payment, and exactly which payment clearance status allows confirmation?
3. **Purchase request detail:** Should managers enter a preferred supplier, or only items/quantities/urgency/justification while the owner chooses supplier and cost?
4. **Cash verification assignment:** Who assigns a handover to a manager, and what happens when the only on-duty manager is also the submitting cashier?
5. **Debt balance access:** Which separate permission, if any, allows a manager to view a specific debt balance? Is access assigned per case and time-limited?
6. **Guest contact access:** Which duties can reveal contact data, for which cases, and should each reveal require a reason?
7. **Room numbering/configuration:** Confirm the authoritative room numbers mapped to the 8 Standard, 10 Executive and 1 Suite records. The type counts alone are fixed, but numbers are not specified.
8. **Offline maximum age:** How long may an offline order remain valid before server review is required, especially across shift close or catalogue changes?
9. **Production discrepancy policy:** Define which combinations of rejected, extra, remake and waste quantities automatically open a clarification case.

## 10. Relevant file and database object index

### Authentication and authorization

- `auth.ts`
- `src/lib/authorization.ts`
- `src/lib/staff-access.ts`
- `src/lib/staff-service-actor.ts`
- `src/lib/staff-transaction-actor.ts`
- `src/lib/staff-cash-policy.ts`
- `src/lib/staff-service-rules.ts`
- `src/app/api/staff/verification/route.ts`
- `src/app/manager/(protected)/layout.tsx`

### Staff operational reads/writes

- `src/app/api/staff/orders/route.ts`
- `src/app/api/staff/operations/route.ts`
- `src/app/api/staff/reception/route.ts`
- `src/app/api/staff/services/route.ts`
- `src/app/api/staff/personal/route.ts`
- `src/lib/staff-redesign.ts`
- `src/lib/staff-remaining.ts`
- `src/lib/staff-outbox.ts`
- `src/components/StaffPendingSync.tsx`
- Legacy paths to consolidate: `src/app/actions/staff-*.ts`, `src/app/api/pos/sales/route.ts`

### Manager projections

- `src/lib/manager-dashboard.ts`
- `src/lib/manager-orders.ts`
- `src/lib/manager-rooms.ts`
- `src/lib/manager-kitchen.ts`
- `src/lib/manager-bar-lounge.ts`
- `src/lib/manager-laundry.ts`
- `src/lib/manager-hall.ts`
- `src/lib/manager-inventory.ts`
- `src/lib/manager-purchase-requests.ts`
- `src/lib/manager-staff.ts`
- `src/lib/manager-cash-handovers.ts`
- `src/lib/manager-clarifications.ts`
- `src/lib/manager-guest-followup.ts`
- `src/lib/manager-operational-reports.ts`
- `src/lib/manager-audit.ts`
- `src/lib/manager-profile.ts`

### Financially sensitive shared paths

- `src/app/api/dashboard/route.ts`, `src/lib/dashboard.ts`
- `src/lib/reports.ts`
- `src/lib/money.ts`
- `src/lib/sales.ts`
- `src/app/api/inventory/receipts/route.ts`
- `src/app/api/purchasing/orders/route.ts`
- `src/app/api/money/movements/route.ts`
- `src/app/api/money/payments/route.ts`
- `src/app/api/pos/catalog/route.ts`
- `src/app/api/pos/sales/route.ts`
- `src/app/api/notifications/route.ts`

### Database

- Schema: `prisma/schema.prisma`
- Seed: `prisma/seed.ts`
- Migrations: `prisma/migrations/**`
- Primary operational objects: `Order`, `OrderItem`, `AuditLog`, `VarianceCase`, `Shift`, `Reservation`, `Room`, `LaundryOrder`, `HallBooking`, `InventoryItem`, `StockMovement`, `GoodsReceipt`, `PurchaseOrder`, `Payment`, `Notification`.

## Concise conclusion

### What already works

- One shared operational database model is already used by staff and manager portals; there are no manager copies of staff transactions.
- The current staff redesign has strong individual verification, active-shift/duty checks, idempotent order creation, permanent original-order attribution and tested self-verification prevention for cash handovers.
- Most manager pages read real shared operational records and deliberately project quantity/status information without direct financial totals.
- The existing test suite passed all 101 tests during this audit.

### Most important gaps

- Several shared APIs bypass the intended role boundary and can expose or mutate financial data despite a safe-looking manager UI.
- Most manager supervisory actions are disabled or disconnected.
- Production, handovers, tasks, guest issues/debts and corrections rely too heavily on audit text instead of authoritative workflow records.
- Offline handling is browser-only; concurrency guards and database constraints are incomplete.
- The fixed 19-room mix, one-hall rule and deployed database state are not verified or enforced.

### Recommended first implementation phase

Start with **Phase 0: centralized authorization and manager-safe response boundaries**. Close direct API/notification/audit exposure before enabling any more manager actions. This provides the security foundation for every later integration phase without changing visual design or duplicating staff records.

### Blocking that phase

No business decision blocks Phase 0. The implementation team will need a development/test `DATABASE_URL` and representative non-production owner, manager, POS and employee accounts to run integration and migration checks. Production database state remains unverified and should not be changed until the Phase 0 policy and tests are reviewed.
