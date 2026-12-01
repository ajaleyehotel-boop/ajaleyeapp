# Manager–Staff Tasks and Service Assignment Results

Date: 6 November 2026

## Result

Manager supervision is now connected to verified staff execution through durable operational tasks and a separate durable service-assignment record. Cash-handover verifier assignments remain independent and were not reused or merged.

No deployment or remote migration was performed.

## Data model and migrations

The existing but previously unmigrated `OperationalTask` and `OperationalTaskEvent` schema was extended and made durable through:

- `20261106130000_operational_tasks_service_assignments`
- `20261106143000_service_assignment_chain`

The first migration creates the task/status/priority enums, task and append-only event tables, source relationships, optimistic version fields, acknowledgement/start/completion/cancellation/review timestamps, idempotency fields, proof reference, service assignments, indexes, foreign keys and relational integrity triggers.

Disposable migration testing identified that the earlier Prisma schema contained `OperationalTask` models but no migration had ever created their database tables or enum types. The unapplied migration was corrected to create those structures rather than assuming they existed. The second migration is a reviewable corrective migration that permits a later accepted service handover while continuing to allow at most one pending handover per order.

`ServiceAssignment` records the property, order, previous employee, receiving employee, requesting/approving manager, reason, request and acceptance idempotency, verification reference, status, timestamps and version. It is deliberately unrelated to `CashHandoverAssignment`.

`Order.currentServiceEmployeeId` identifies current service responsibility. `Order.staffId` remains the immutable original ordering employee. Production employees and payment/cashier attribution are unchanged.

## Task lifecycle

The staff lifecycle is:

`ASSIGNED -> ACKNOWLEDGED -> IN_PROGRESS -> COMPLETED`

Department tasks begin as `OPEN`. The first eligible employee to acknowledge wins an atomic versioned claim and the task moves directly to `ACKNOWLEDGED`. A simultaneous claimant receives a stale-task result and no event or notification is written.

Rules:

- Staff cannot skip acknowledgement or move directly from assigned to completed.
- Notes are append-only dated events and do not change task status.
- Completion records task completion only. It does not prepare food, serve items, collect payment, settle debt or update production.
- Managers can reassign non-terminal work only with a reason. Reassignment resets acknowledgement/start state and increments the version.
- Managers can cancel non-terminal work only with a reason.
- Completed work can be reviewed, but review does not alter an underlying order, reservation, laundry job, hall booking, production record or payment.
- Explanation requests are permanent task-history events and safe targeted notifications.
- Every protected mutation uses an expected version and actor-scoped idempotency key. A changed payload cannot reuse the same key.

## Delegated manager permissions

Manager role alone is insufficient. The current manager account must have the specific configured permission (or an explicitly configured `*` permission):

| Action | Required permission |
|---|---|
| Create/assign follow-up | `task.assign` |
| Set non-default priority | `task.priority` |
| Set due time | `task.due` |
| Reassign or cancel | `task.reassign` |
| Review completion | `task.review` |
| Request explanation | `task.request_explanation` |
| Request service handover | `service.assign` |

The authorization service does not add these permissions based on the `MANAGER` role. Managers cannot grant themselves permissions through this workflow. If the permissions have not been configured on the account, the API denies the mutation and the task drawer displays neutral unavailable wording.

Staff require the configured `task.execute` permission, their own active non-POS account, fresh purpose-bound `TASK` verification, an active shift, an outlet assignment and a matching property/service area/duty. The shared POS account identifies the centre only and cannot accept or complete work.

## Connected controls

The existing manager shell exposes an Operational Tasks drawer only on:

- Dashboard
- Orders
- Kitchen
- Indoor Bar and Lounge
- Laundry
- Guest Follow-up

The drawer loads only real source records appropriate to the current page. It does not enable a control when no supported source record exists. Managers can assign an eligible on-shift employee, set permitted priority/due details, reassign, cancel, request an explanation and review completion. Orders also expose the separately permissioned service-handover request.

The existing staff shell shows Assigned Work on Home and within existing operational modules; no sidebar page was added. After fresh individual verification, the employee can read only their own or eligible department work, acknowledge/claim it, start it, complete it and add permanent notes. Pending service handovers appear separately and require explicit receiving-employee acceptance.

The charcoal responsive design and existing navigation were retained.

## Service handover behavior

A manager with `service.assign` requests handover to an eligible active employee at the order outlet. The previous employee is the current service employee, falling back to the original ordering employee for the first handover.

The receiving employee must verify individually and accept while assigned to the matching outlet. Acceptance atomically changes `Order.currentServiceEmployeeId`; it never changes:

- original `Order.staffId`;
- production employee evidence;
- cashier or payment attribution;
- order, production, service or payment status.

At most one pending handover exists for an order. Accepted assignments remain historical evidence, allowing a later explicit handover to record a new previous and receiving employee.

## Security and response boundaries

- Manager property and permission checks run before task data mutation.
- Source IDs are resolved server-side and must belong to the manager property.
- Assignees must be active, non-POS, `task.execute`-authorized, outlet-assigned and currently on shift in the selected service area.
- Staff identity is derived from the signed proof; client-supplied employee identity is not accepted.
- Department, outlet, duty, property and current-assignee checks are rerun inside protected operations.
- Database triggers reject cross-property creators, assignees, source records and service receivers.
- Task events are append-only at the database layer.
- Notifications contain only task references and neutral action text. They contain no financial amounts, guest contact details, manager notes or staff prose.
- Task responses use explicit projections and contain no order prices, payment values or customer financial data.
- Indoor Bar and Lounge continue using the existing order rules: Indoor Bar has no table assignment, while Lounge retains its table context.

## Tests and actual results

### Disposable PostgreSQL 16.15

The complete 20-migration history is applied to the dedicated loopback database `ajaleye_handover_disposable_empty`.

Database-backed task suite: **1 file passed, 3 tests passed**.

It verified:

- two separate real connections claiming the same department task result in exactly one winner;
- cross-property assignment is rejected by the database;
- task history cannot be updated;
- duplicate actor/idempotency intent is rejected;
- service responsibility can change while original ordering attribution remains unchanged.

The existing production PostgreSQL suite previously passed **4/4** and was not replaced by these tests.

### Application checks

- Full Vitest suite: **31 files passed, 2 skipped; 161 tests passed, 7 skipped**. The seven skipped tests are the separately executed database-only production and task suites.
- Task policy tests cover unconfigured/revoked manager authority, valid and invalid state transitions, wrong employee, wrong outlet/duty, cross-property and cancelled-task denial.
- Response-boundary tests confirm task routes omit financial/contact fields and cannot update production or payments.
- TypeScript: passed.
- Targeted ESLint: passed with no errors or warnings in the task implementation.
- Prisma schema format and validation: passed.
- Prisma client generation with `--no-engine`: passed.
- Next.js 16.4.1 production build: passed, including TypeScript and 84 static pages.

## Remaining limitations

- Permission values must be assigned through the existing authorized account-management process; this phase does not create a permission-administration UI or auto-grant manager authority.
- Department task claiming is implemented in the API and concurrency policy. The current manager control favors explicit employee assignment; a dedicated department-queue creation control can be added later without changing the model.
- Unsupported source workflows are not shown in the manager task drawer. No placeholder task is created for a missing business record.
- General service-handover cancellation/revocation UI is not included. A pending assignment remains pending until accepted or handled through a later narrowly authorized lifecycle extension; it does not change responsibility before acceptance.
- Real browser automation was not run. The production build and route/component checks passed, but staging should exercise the drawer and staff verification flow with test-only manager, POS and employee accounts.
- No production migration or production permission configuration was performed.

## Recommended next step

In staging, configure the delegated permissions on test manager and employee accounts, apply both migrations to a disposable copy, and smoke-test each connected source page. The next implementation phase should add explicit pending service-handover revocation and a manager department-queue control, preserving the same version, idempotency, outlet and attribution boundaries.
