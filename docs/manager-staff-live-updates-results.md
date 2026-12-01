# Manager–Staff Live Updates Results

Date: 6 November 2026

## Result and selected transport

The portals now use **durable incremental polling**, not WebSockets, SSE or instantaneous push. The repository defines a conventional Next.js Node build/start application and a local PostgreSQL service, but it contains no configured managed message broker and no deployment contract guaranteeing persistent connections or a single long-lived application process. Process memory is therefore not used for delivery.

Visible online tabs poll every **5 seconds**. A **60-second recovery refresh** reloads authoritative data even when no event was observed. Failures use bounded exponential backoff up to 30 seconds. Hidden/offline tabs pause network work and reconnect when visible/online. Every poll re-authenticates and re-evaluates current property, permission, assignment, shift and outlet scope.

The UI labels reconnecting and stale state neutrally. It does not claim instantaneous delivery or that browser connectivity proves synchronization.

## Durable outbox

Migrations:

- `20261106190000_operational_event_outbox`
- `20261106191000_operational_event_department_scope`
- `20261106192000_owner_financial_event_coverage`

`OperationalEvent` is a PostgreSQL-backed append-only invalidation stream with an increasing sequence cursor. Its payload is restricted to:

- event ID and sequence cursor;
- property;
- audience and optional employee/outlet/department/permission scope;
- entity type and entity reference;
- event type;
- record version;
- database commit time.

It contains no amount, price, credential, verification proof, guest contact, audit prose, staff explanation or manager note.

Database triggers write signals in the same transaction as authoritative changes to orders, production tickets/events, operational tasks, service assignments, variance cases, payments/refunds, cash movements, goods receipts, purchase orders, stock movements, cash handovers, handover assignments/actions and cashier responses. A business rollback therefore rolls back its event. A corrective migration adds production-department scope so Kitchen activity reaches authorized Kitchen duty even when the order originated at another outlet. A separate migration covers owner financial invalidations while exposing only neutral quantity/status invalidations to manager operational audiences.

The event is only an invalidation signal. The client refreshes the existing server component and safe loader/API path; it never treats event metadata as authoritative business data and never prefetches financial detail from an operational event.

## Authorization boundaries

`GET /api/updates` is dynamic, private and no-store and has four explicit scopes:

| Scope | Authorization |
| --- | --- |
| `staff` | Active account plus current staff context; only the employee target, current outlet, or matching duty/department |
| `manager` | Active manager/owner operational account; same property, required delegated permission and optional manager assignment target |
| `owner-operational` | Independent active OWNER authorization |
| `owner-financial` | Independent active OWNER financial authorization |

The server never returns all-property events for browser-side filtering. A revoked account, permission, assignment, outlet or shift ceases to authorize later polls. Manager payment signals say only that settlement status changed; they carry no amount. Owner financial invalidations use a separate audience and separately authorized request.

## Snapshot, replay and recovery

The first request establishes the current durable cursor and requires an authorized refresh. This avoids the snapshot/subscription gap: the refreshed snapshot is loaded after cursor establishment, and later committed events are requested from that cursor.

Subsequent requests return at most 100 ordered events. `hasMore` causes immediate bounded page draining. Duplicate signals and multiple versions are harmless because they only trigger an authoritative refresh. The highest delivered sequence becomes the next cursor, so reconnects resume after the last delivered event.

If a cursor predates the oldest retained authorized event, the endpoint returns `resetRequired`; the browser performs a full authorized refresh and starts from the new cursor. The replay design assumes a seven-day retention target. No request deletes events. A deployment maintenance job may prune older rows only after monitoring active cursor age.

Client fetches are aborted on unmount/re-navigation. Timers and visibility/online listeners are removed, and hidden tabs do not keep polling. This avoids leaked long-running connections; the selected transport does not hold a persistent connection per tab.

## Connected portal surfaces

The poller is mounted once in the shared staff workspace and in the protected manager and owner layouts. It therefore refreshes the existing authorized loaders for:

- Staff Home and Orders;
- Kitchen, Indoor Bar and Lounge queues;
- staff operational tasks, service handovers and clarification indicators;
- Manager Dashboard, Orders, Kitchen Oversight and Bar/Lounge;
- manager operational tasks, cash-handover queue/status and Clarifications;
- owner operational pages through `owner-operational`;
- owner financial pages through the separate `owner-financial` path.

Existing 20-second staff/owner blanket refresh hooks were retired where the shared cursor poller supersedes them.

Room, laundry and hall workflows that still lack authoritative mutations were not fabricated. When those mutations are implemented they must commit a scoped `OperationalEvent` in the same transaction, identifying the property, safe source reference, event type, version and eligible outlet/employee/department audience.

## Offline behavior

The existing IndexedDB order queue remains unchanged. A locally queued action does not create a central event and cannot appear in manager or owner views before the server accepts and commits it. Once uploaded, the authoritative record and event receive database commit time; existing business records retain their original client/action time where that workflow already records it.

The connectivity badge reports only browser connectivity. The update indicator separately reports current, reconnecting or temporarily stale delivery. Neither claims that all records are synchronized.

## Tests and actual results

- Focused event-access tests: **6 passed**. They cover initial cursor coordination, manager property/permission/assignment scoping, staff employee/outlet isolation, owner financial separation, cursor expiry and safe payload projection.
- Disposable PostgreSQL outbox tests: **3 passed** using PostgreSQL 16.15 and separate committed/rolled-back transactions. They verify transactional event creation, no event after rollback, targeted staff/manager/owner delivery, safe payload fields and replayable successive versions.
- Both focused files together: **2 files passed, 9 tests passed**.
- Prisma formatting and schema validation: passed.
- Disposable migration application: passed; all **24 migrations** are current.
- Prisma client generation with `--no-engine`: passed for type generation.
- TypeScript `tsc --noEmit`: passed.
- Full Vitest suite: **34 files passed, 4 database-only files skipped; 174 tests passed and 13 skipped**. The live-update PostgreSQL file is one of the guarded files and was run separately above with 3/3 passing.
- Targeted ESLint for the update endpoint, poller, layouts, event services and tests: passed with no errors or warnings. Existing repository-wide lint debt was not changed.
- Next.js 16.4.1 production build: passed with exit code 0; TypeScript completed, `/api/updates` compiled as dynamic, and 86 static pages were generated.

The real PostgreSQL tests validate the outbox transport; they are not mocked delivery tests.

## Deployment requirements and limitations

- Apply both migrations before enabling polling clients.
- Ensure the application runtime can query PostgreSQL on every poll; no sticky session or single-process memory is required.
- Configure a maintenance job for the chosen retention period only after active-cursor monitoring exists. Without pruning, replay remains correct but the outbox grows.
- Five-second polling is near-real-time, not push. At normal connectivity, committed changes are expected to invalidate another visible portal within approximately 5 seconds plus loader latency.
- This phase does not replace the offline order queue or add an offline submission registry.
- Browser automation across multiple signed-in test accounts was not available in the repository. The endpoint, client lifecycle and real database behavior are covered, but staging should still exercise two-browser staff/manager/owner journeys.
- Events do not prove delivery of every intermediate visual state; the current authoritative loader is deliberately the source of truth.

## Recommended next step

Run a staging smoke test with separate staff, assigned manager and owner accounts, measure polling/database load, and configure outbox retention monitoring. If a future hosting contract provides a durable managed broker or guaranteed persistent service, the same outbox and authorization functions can feed SSE/WebSocket delivery without changing business transactions or safe response boundaries.
