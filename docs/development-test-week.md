# Seven-day development test dataset

## Result

Run `AJAL_TEST_WEEK_20261106A` was created and verified in the dedicated loopback PostgreSQL database `ajaleye_test_week_20261106a`. The database contains only migrations and this fictional run. No configured `DATABASE_URL`, remote database, production data, or shared catalogue was read or changed.

Business dates are 26 October through 1 November 2026 in `Africa/Lagos`. The machine-readable manifest is generated at `.tmp/development-test-weeks/AJAL_TEST_WEEK_20261106A.json`. This file is deliberately gitignored because it is a run artifact.

## Safety and repeatable commands

The scenario script ignores `DATABASE_URL`. It requires `AJAL_TEST_WEEK_DATABASE_URL`, restricts the host to `localhost`/`127.0.0.1`, restricts database names to `ajaleye_test_week_*`, refuses a database containing any property, and requires this exact execution acknowledgement:

```powershell
$env:AJAL_TEST_WEEK_EXECUTION='I_UNDERSTAND_THIS_IS_DISPOSABLE'
$env:AJAL_TEST_WEEK_DATABASE_URL='postgresql://<local-test-user>@127.0.0.1:55440/ajaleye_test_week_demo'
$env:AJAL_TEST_WEEK_PASSWORD='<local 14+ character secret>'
```

Create the isolated database and apply migrations:

```powershell
./scripts/development-test-week-db.ps1 -Action start -RunId AJAL_TEST_WEEK_DEMO
./scripts/development-test-week-db.ps1 -Action create-db -RunId AJAL_TEST_WEEK_DEMO -Execute
$env:DATABASE_URL=$env:AJAL_TEST_WEEK_DATABASE_URL
npx prisma migrate deploy
npm run test-week:create -- --run-id AJAL_TEST_WEEK_DEMO --start 2026-10-26 --execute
```

Verify and summarize:

```powershell
npm run test-week:verify -- --run-id AJAL_TEST_WEEK_DEMO --start 2026-10-26
npm run test-week:summary -- --run-id AJAL_TEST_WEEK_DEMO
```

Cleanup previews are non-destructive by default:

```powershell
npm run test-week:remove -- --run-id AJAL_TEST_WEEK_DEMO
./scripts/development-test-week-db.ps1 -Action drop-db -RunId AJAL_TEST_WEEK_DEMO
```

Because audit, production, task, room-service, laundry, hall and operational-event evidence is append-only, row-by-row deletion is deliberately refused. Dispose the dedicated database instead:

```powershell
./scripts/development-test-week-db.ps1 -Action drop-db -RunId AJAL_TEST_WEEK_DEMO -Execute -Confirm AJAL_TEST_WEEK_DEMO
```

The drop helper derives the database name from the run ID, requires its `ajaleye_test_week_` prefix, and requires exact confirmation. It cannot target the normal application database.

## Configuration and identities

The property has exactly 8 Standard, 10 Executive and 1 Suite room, using explicitly fictional `TST-*` numbers; one hall; Reception (`RCP-01`), Indoor Bar (`IBR-01`) and Lounge (`LNG-01`) payment identities; no Indoor Bar tables; and two Lounge tables. Five products have explicit `FOOD` or `DRINK` production classes and immutable order-item destinations. Food routes to Kitchen, while bar and lounge drinks route to their respective teams.

The run creates an owner, two managers, Reception, Indoor Bar, Lounge, Kitchen, Laundry and Hall staff, plus three POS-centre identities. The centre identities have only `pos.login` and use `RCP-01`, `IBR-01` and `LNG-01`; they establish the workstation context but are not order, production, payment, clarification or handover-response actors. Kitchen uses the individually authenticated `KIT-STAFF-001` cook with an active Kitchen shift and only `kitchen.record_production`; it receives no payment authority.

For a created run, account emails and its generated/local password are written only to the gitignored, mode-restricted file:

```text
.tmp/development-test-weeks/<run-id>-local-access.txt
```

Do not commit or paste that file. Start the application with the disposable database URL. Use a listed centre ID on the staff login, or the listed fictional email on the owner/manager login. Owner is oversight-only; order execution uses individually verified staff. POS-centre identities never become responsible employees.

## Created scenario

- Five non-overlapping reservations cover arrivals, in-house stays and departures across Standard, Executive and Suite rooms. Tasks cover cleaning, readiness, maintenance and guest follow-up. One checked-in/confirmed stay remains unsettled.
- Eight orders cover room service, Indoor Bar, Lounge table service, takeaway and a hall event. Order, production, service and settlement states are independent.
- Production contains Kitchen, Indoor Bar and Lounge attribution, partial preparation, rejection, remake, waste, extra portion, and a kitchen-only record marked for review.
- Payments include settled cash, settled card, a recorded room charge, a pending bank transfer and a split cash/card collection. The transfer remains unverified. Room charge is counted once as an order charge and not as collected cash.
- Three closed/submitted shifts produce an exact handover receipt, a shortage receipt with recount/explanation evidence and open review, and a still-active pending verification assignment. Receipt does not erase the shortage.
- Operational coordination includes assigned/acknowledged/in-progress/completed tasks, one accepted service handover that preserves the ordering employee, one pending clarification, and one independently reviewed operational resolution.
- Laundry includes delivered, ready and overdue processing jobs, immutable catalogue prices, actor events and one damaged-item incident.
- Hall data includes one non-overlapping tentative hold and one confirmed event linked to setup work and a food/drink order. Confirmation has an authoritative hall payment; managers did not create general Payment evidence or manually settle an order.
- Inventory has opening quantities, a low-stock item/neutral notification, a delivery with recorded shortage context, and a purchase request still pending owner approval. No impossible negative stock or expenditure approval was generated.
- A guest follow-up and one genuinely outstanding order/reservation context exist. Only the one debt-related fictional guest has a phone value.

## Expected and actual financial results

The manifest independently sums the fixed scenario specification; verification compares those values with database aggregates rather than calling dashboard calculations.

| Business date | Recorded sales/charges | Settled collections | Outstanding |
|---|---:|---:|---:|
| 2026-10-26 | ₦9,000 | ₦9,000 | ₦0 |
| 2026-10-27 | ₦22,500 | ₦7,500 | ₦15,000 |
| 2026-10-28 | ₦10,500 | ₦0 | ₦10,500 |
| 2026-10-29 | ₦5,000 | ₦0 | ₦5,000 |
| 2026-10-30 | ₦70,000 | ₦0 | ₦70,000 |
| 2026-10-31 | ₦2,000 | ₦0 | ₦2,000 |
| 2026-11-01 | ₦7,500 | ₦7,500 | ₦0 |
| **Week** | **₦126,500** | **₦24,000** | **₦102,500** |

Recorded sales/charges means each non-cancelled scenario order's `totalMinor` once. Collected means only `SETTLED` payments. Outstanding is the non-negative order total less settled payments; no item-level “quantity paid” is inferred. Cash handovers are separate snapshots. Refund and complimentary totals are zero.

Actual database totals matched all three weekly manifest totals. The pending transfer and recorded room charge were correctly excluded from settled collections.

## Verification actually run

The complete 26-migration history applied to a fresh PostgreSQL 16.15 database. The first real scenario run exposed that `Order.hallBookingId` and `OperationalEvent.outletId` existed in Prisma but were absent from migration history. Corrective migration `20261106210000_test_week_schema_drift` adds only those columns, indexes and foreign keys; no rows are inferred or backfilled.

Database verification passed all 11 checks:

- exact room mix, one hall and no Indoor Bar tables;
- no shared POS identity used as a responsible order or payment actor;
- durable production employee attribution;
- shortage retained after receipt and one pending handover assignment;
- bank transfer remains unverified;
- explicit manager operational projection contains no amount/price/cost fields;
- independent weekly owner sales and settled-collection totals match database aggregates.

Final counts are 12 users, 19 rooms, 8 orders, 7 payments, 33 production events, 5 operational tasks, 3 laundry orders, 3 handovers, 2 variance cases and 286 outbox events. Cleanup dry-run found exactly one fictional property in the dedicated database and proposed database disposal only.

Repository checks after the final run:

- Prisma schema validation: passed against the disposable URL.
- TypeScript `--noEmit`: passed.
- Targeted ESLint for the dataset script: passed with no warnings or errors.
- Full Vitest suite: 37 files passed, 5 guarded database files skipped; 184 tests passed, 18 skipped. The guarded suites were not misreported as run by this command.
- Next.js 16.4.1 production build: passed (exit code 0).

## Portal and live-update status

The database-backed projections and existing authorization tests establish the data connections and financial boundary, but no browser automation was completed in this run. Therefore no screenshots are claimed and individual rendered portal journeys remain a manual smoke check using the local access file.

Historical creation generated durable outbox events, but it does not measure live delivery. The application uses authorized incremental polling every five seconds with a 60-second recovery refresh. A separate fresh authenticated staff-order → production → manager-task → staff-response → payment browser journey was not run, so observed refresh delay is **not measured** and no push delivery is claimed.

Recommended manual smoke sequence:

1. Start Next with `DATABASE_URL` set to this disposable database and use the local access file.
2. As Reception/Bar/Lounge staff, create a new order using an active verified shift.
3. In a separate authorized Kitchen/Bar/Lounge session, observe the production queue and update it.
4. As an explicitly permitted manager, assign a follow-up; acknowledge/complete it as the assigned employee.
5. Record a supported payment as the verified cashier and compare owner totals with the new transaction.
6. Record timestamps at commit and at each visible refresh; expected polling delay is up to roughly five seconds plus loader latency, but the measured result must be recorded before deployment.

## Unsupported or intentionally unavailable

- There is no authoritative debtor/contact-attempt model. The dataset records an outstanding order and minimal debt-related guest contact, but does not fabricate debt workflow rows.
- There is no item-level payment allocation, so split payments do not produce invented “quantity paid.”
- Production does not currently create authoritative inventory consumption links. Opening and receipt movements are genuine inventory records, but sale-consumption movements were not fabricated.
- A receiving shortage has authoritative receipt quantity and neutral notes, but no separate durable supplier-claim workflow.
- Browser rendering, fresh-auth proof journeys and measured polling delay remain unverified.
- The historical loader uses Prisma transactions, real foreign keys/exclusion constraints and the same database outbox triggers, but it does not mint expired historical verification proofs or call HTTP routes. It must not be treated as proof that every interactive authorization path was exercised; existing route/service tests cover those policies, and the fresh multi-session smoke sequence above remains required.

No application screen contains hard-coded sample values, and the normal production seed/start path is unchanged.
