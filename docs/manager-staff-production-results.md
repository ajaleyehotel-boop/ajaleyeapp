# Manager–Staff Authoritative Production Results

Date: 6 November 2026

## Result

Kitchen, Indoor Bar and Lounge production state is now stored as durable production tickets and append-only production events. Manager and staff production loaders read those records instead of reconstructing state from `AuditLog` prose. Orders, payments, service state and production state remain separate.

No migration was applied to a remote database and no production data was changed.

## Data model and quantity definitions

`Product.productionClass` is the explicit product-level routing configuration. It is intentionally nullable: an existing product that cannot be classified safely remains unconfigured rather than being guessed from its name.

`ProductionTicket` identifies the property, optional source order, department, current ticket stage and optimistic-lock version. There can be one ticket for each order/department pair. An orderless Kitchen ticket is permitted for kitchen-only production.

`ProductionEvent` is append-only evidence linked to the ticket and, where applicable, the order, order item, product, employee and shift. It records an event type, incremental quantity, reason, review status, timestamp, idempotency key, payload hash and correction reference.

Quantity semantics are incremental:

- `RECEIVED`, `ACCEPTED`, `PREPARED`, `REJECTED`, `EXTRA`, `REMAKE` and `WASTE` add the quantity in that event to the corresponding cumulative total.
- A retry with the same employee/idempotency key cannot add another event.
- `EXTRA` and `REMAKE` describe requested or created work; they do not automatically count as prepared output.
- Item readiness is based on usable prepared quantity (`prepared - rejected - waste`) meeting the ordered quantity.
- Partial quantities remain partial. A rejected, wasted or remade part does not falsely make the ticket or order ready.
- Corrections are represented by a later `CORRECTION` event referencing the earlier event. Existing events cannot be updated or deleted. No general correction control was exposed in this phase, so unsupported corrections remain unavailable rather than silently rewriting evidence.

The database also prevents changes to the original `Order.staffId` and the historical `OrderItem.destination` routing snapshot.

## Routing and transitions

Routing is based on explicit product configuration and service context:

- Every `FOOD` item routes to `KITCHEN`, independent of service location.
- A `DRINK` served at Indoor Bar routes to `INDOOR_BAR`.
- A `DRINK` served in Lounge routes to `LOUNGE`.
- An ambiguous drink context must include an allowed explicit destination; it is rejected if the server cannot establish one.
- Indoor Bar orders do not acquire table numbers. Lounge continues to support its existing location/table context.

The production ticket lifecycle is:

`NEW -> ACCEPTED -> PREPARING -> READY -> COLLECTED`

Transitions cannot be skipped or reversed. `READY` is rejected until every linked item has sufficient usable prepared quantity. Payment status, order status and service/collection status are not inferred from production events.

## Authorization and attribution

Protected writes continue through the existing verified staff actor policy. The server establishes the active individual employee, property, duty, permission, shift, outlet and terminal context; it does not accept client-supplied authority.

The ordering employee remains permanently attributed through `Order.staffId`. Each production event separately identifies the responsible production employee and shift. Managers receive supervisory projections only and do not impersonate production workers or mutate their evidence.

Cross-property, wrong-department, wrong-employee/shift and stale-version writes are denied. Database triggers enforce the relational invariants as a second boundary beneath the application checks.

## Migrations and historical data

Two reviewable migrations were added:

- `20261104140000_authoritative_production` creates the production enums, nullable product classification, tickets, events, relationships, indexes and idempotency constraint.
- `20261104150000_production_integrity` adds cross-record integrity checks, append-only protection and immutable original-order/routing attribution.

There is deliberately no destructive or speculative backfill. Existing `OrderItem.destination` values remain historical snapshots. Existing audit prose remains legacy/unverified history and is not converted into quantities or ticket stages. No assignments, tickets, quantities or employee evidence are fabricated. Unconfigured products must be classified explicitly before new production routing.

## Connected application surfaces

- Staff order creation creates the appropriate department tickets from explicit product configuration.
- Staff Kitchen records durable incremental production activity, including partial preparation, rejection, extras, remakes and waste.
- Staff Indoor Bar and Lounge completion actions now write authoritative production stages and quantities.
- Kitchen-only production creates an orderless Kitchen ticket and review event; it does not create a sale, order or payment.
- Manager Kitchen, Bar/Lounge and Orders loaders read production tickets/events for stage, quantity, timing and responsibility.
- The owner Inventory page includes a small production-classification control backed by `/api/owner/production-config`; it uses the existing owner authorization and property scope.

The existing charcoal responsive components and navigation were retained.

## Response and financial boundaries

Manager and production staff projections use explicit fields. Kitchen and manager production data exposes references, item names, quantities, stages, timing, department and staff attribution. It does not expose prices, order/payment totals, payment records, customer financial information or full guest contact data.

Legacy audit summaries and notifications generated by these writes use neutral structured text. Kitchen-only reasons and production quantities are not copied into general notifications. Manager Kitchen displays only that a reason was recorded, not sensitive free-form prose in a general feed.

## Checks and actual results

### Real PostgreSQL

PostgreSQL 16.15 was run as a workspace-local disposable instance on loopback using the dedicated database `ajaleye_handover_disposable_empty`. The complete migration history, including both production migrations, was applied to that disposable database.

The database-backed production suite used separate real connections where concurrency was required. Result: **1 file passed, 4 tests passed**.

It verified:

- partial append-only production and duplicate-intent rejection;
- database rejection of cross-property and wrong-employee evidence;
- immutability of production events, original ordering employee and routing snapshot;
- two concurrent optimistic version claims produce exactly one winner.

An initial rerun found the disposable server stopped and failed with `ECONNREFUSED`; it was restarted and the same suite then passed. It did not fall back to mocks.

### Application tests and build

- Production policy/service/response-boundary tests: included in the passing full suite.
- Full Vitest suite: **29 files passed, 1 skipped; 153 tests passed, 4 skipped**. The four normally skipped tests are the PostgreSQL-only suite reported separately above.
- TypeScript: `npx tsc --noEmit` passed.
- Targeted ESLint on the changed production files: passed.
- Prisma schema validation against the disposable connection: passed.
- Prisma client generation with `--no-engine`: passed. A standard Windows generation attempt could not replace a locked engine DLL (`EPERM`); this is an environment/file-lock limitation, not schema validation evidence.
- Next.js 16.4.1 production build: passed, including compilation, TypeScript, page-data collection and 82 static pages.

## Remaining limitations

- Existing ambiguous products require explicit owner classification; the system does not guess from product names.
- Legacy audit-only production cannot be converted reliably and remains unverified history.
- A dedicated general correction UI is not exposed; the schema supports traceable correction events and the database prevents silent edits.
- Kitchen-only review is recorded, but broader owner review/resolution workflows are outside this phase.
- The PostgreSQL tests cover the production integrity and version race relevant to this change; broader high-contention load testing remains a deployment-environment check.
- No automated browser smoke test was run. The production build and component/route tests passed, but assignment of real staff permissions, terminals and product classifications should be exercised with test-only accounts in staging before deployment.
- The standard Prisma engine binary should be regenerated after releasing the local Windows file lock before packaging a deployment artifact.

## Recommended next integration step

In staging, classify all currently unconfigured products, run the two migrations against a disposable copy of representative data, regenerate the normal Prisma client, and execute test-account smoke journeys for Kitchen, Indoor Bar and Lounge. After that, the next implementation phase should add a narrowly authorized review UI for append-only production corrections and kitchen-only review, without expanding manager financial access.
