# Seven-day development test dataset

## Result

Run `AJAL_TEST_WEEK_FULL_QA_20261202` was created and verified in the dedicated loopback PostgreSQL database `ajaleye_test_week_full_qa_20261202`. The database contains only migrations, this fictional run, and the disposable records written by the browser E2E checks. No remote database, production data, or shared catalogue was read or changed.

Business dates are 26 October through 1 November 2026 in `Africa/Lagos`. The machine-readable manifest is generated at `.tmp/development-test-weeks/AJAL_TEST_WEEK_FULL_QA_20261202.json`. This file is deliberately gitignored because it is a run artifact.

## Final pre-deployment QA — 2 December 2026

The final run used an isolated production build at `http://127.0.0.1:3001`; the developer's existing port `3000` process was not changed. All credentials and PINs stayed in the gitignored local-access artifact and were redacted from generated reports.

- Demo integrity: all 15 checks passed, including the exact room catalogue `101`–`119`, Staff IDs of two to five letters, Kitchen Station isolation, per-employee transaction PINs, manager financial-field restrictions, and baseline owner totals.
- Browser smoke: 71 authenticated route/viewport visits passed with zero console/page/HTTP errors, zero bad redirects and zero horizontal-overflow failures. Coverage included owner, manager, POS, Kitchen, login boundaries, retired shift redirects, and widths `390`, `768`, `1280`, and `1536`.
- Room catalogue: the rendered staff Rooms workspace was asserted to contain exactly Standard `101`–`108`, Executive `109`–`118`, and Suite `119`.
- Transaction E2E: all 17 checks passed for POS login, fresh employee verification, food order creation, immutable server attribution, Kitchen receipt/preparation/issue/collection, reconciliation evidence, and manager oversight.
- Staff PIN reset E2E: all 8 checks passed for link loading, token removal from the address bar, atomic PIN update, lock clearing, consumed-token replay rejection, expired-token rejection, Kitchen Station login, and successful verification with the new four-digit PIN.
- Unit/route suite: 56 files and 310 tests passed; 5 guarded PostgreSQL files and 21 tests were intentionally skipped in that command.
- Guarded PostgreSQL suite: all 5 files and all 21 tests passed against a separate fresh disposable database after all 32 migrations applied successfully.
- TypeScript, production build (99 generated pages), and ESLint completed with zero errors. ESLint still reports 67 non-blocking legacy warnings.
- Security update completed: the upgrade tool selected Next.js `16.5.0`; matching ESLint configuration and the lockfile were updated. The updated isolated checkout passed the full 310-test suite, production build (99 pages), and all 71 browser checks with zero errors. The build command now explicitly regenerates Prisma before compiling.

The E2E runs intentionally added two food orders (one diagnostic attempt and one completed proof), Kitchen evidence, reset-token evidence and detected variances. The final disposable database therefore contains 13 users, 19 rooms, 10 orders, 7 payments, 40 production events, 5 tasks, 3 laundry orders, 3 historical handovers, 5 variance cases and 337 operational events.

Live Gmail delivery was not exercised because `SMTP_USER`, `SMTP_APP_PASSWORD`, `APP_BASE_URL` and `EMAIL_DELIVERY_ENABLED=true` are not configured locally. The complete reset-token and new-PIN flow was exercised without sending an email; unit tests separately cover the mail configuration boundary. A live inbox test remains required after those Vercel variables are supplied.

## Safety and repeatable commands

The scenario script ignores `DATABASE_URL`. It requires `AJAL_TEST_WEEK_DATABASE_URL`, restricts the host to `localhost`/`127.0.0.1`, restricts database names to `ajaleye_test_week_*`, refuses a database containing any property, and requires this exact execution acknowledgement:

```powershell
$env:AJAL_TEST_WEEK_EXECUTION='I_UNDERSTAND_THIS_IS_DISPOSABLE'
$env:AJAL_TEST_WEEK_DATABASE_URL='postgresql://<local-test-user>@127.0.0.1:55440/ajaleye_test_week_demo'
$env:AJAL_TEST_WEEK_PASSWORD='<local 14+ character secret>'
$env:AJAL_TEST_WEEK_STATION_PASSWORD='<different local 14+ character Kitchen Station secret>'
$env:AJAL_TEST_WEEK_STAFF_PIN='<non-committed four digits>'
$env:AUTH_SECRET='<local 32+ character secret used by the application and demo PIN hashing>'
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

The property has exactly 8 Standard rooms (`101`–`108`), 10 Executive rooms (`109`–`118`) and 1 Suite (`119`); one hall; Reception (`RCP-01`), Indoor Bar (`IBR-01`) and Lounge (`LNG-01`) payment identities; no Indoor Bar tables; and two Lounge tables. Five focused demo products have explicit `FOOD` or `DRINK` production classes and immutable order-item destinations. Food routes to Kitchen, while bar and lounge drinks route to their respective teams.

The run creates an owner, two managers, six individual operational employees, three POS-centre identities, and a separate Kitchen Station. Individual Staff IDs are derived from the fictional names, contain letters only, and are no longer than five characters. The POS identities have only `pos.login` and use `RCP-01`, `IBR-01` and `LNG-01`. `KIT-01` has only `kitchen.station`, is assigned to the Restaurant, has no shift and no POS authority, and cannot become the responsible employee. The individual Kitchen employee uses `FICCO`, a four-digit transaction PIN and only the scoped Kitchen permissions required by the demo.

For a created run, account emails and its generated/local password are written only to the gitignored, mode-restricted file:

```text
.tmp/development-test-weeks/<run-id>-local-access.txt
```

Do not commit or paste that file. It contains the common fictional account password, the distinct Kitchen Station password, the four-digit staff PIN, all shared station IDs, all individual Staff IDs, and the fictional owner/manager emails. Start the application with the disposable database URL and the same `AUTH_SECRET` (or `STAFF_PIN_PEPPER`) used during creation. Use a listed POS ID on the staff login, `KIT-01` on `/kitchen/login`, or a listed fictional email on the owner/manager login. Owner is oversight-only; every protected operational write uses an individual Staff ID and four-digit PIN. Shared stations never become responsible employees.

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

The complete migration history applied to a fresh PostgreSQL 16.15 database. The first real scenario run exposed that `Order.hallBookingId` and `OperationalEvent.outletId` existed in Prisma but were absent from migration history. Corrective migration `20261106210000_test_week_schema_drift` adds only those columns, indexes and foreign keys; no rows are inferred or backfilled.

Database verification now includes 15 checks:

- exact room mix, one hall and no Indoor Bar tables;
- no shared POS identity used as a responsible order or payment actor;
- `KIT-01` is active, Restaurant-scoped, production-only, shiftless, PIN-less and never used as the responsible employee;
- all six individual Staff IDs contain only two to five letters and all six accounts have a current transaction-PIN hash;
- durable production employee attribution;
- shortage retained after receipt and one pending handover assignment;
- bank transfer remains unverified;
- explicit manager operational projection contains no amount/price/cost fields;
- independent weekly owner sales and settled-collection totals match database aggregates.

The baseline dataset contains 13 users: owner, two managers, six individual employees, three POS identities and `KIT-01`. The E2E runs add disposable order, production, reset-token and variance evidence; use `test-week:summary` for the exact post-test counts. Cleanup dry-run must find exactly one fictional property and propose database disposal only.

Repository checks after the final run:

- Prisma schema validation: passed against the disposable URL.
- TypeScript `--noEmit`: passed.
- Targeted ESLint for the dataset and E2E scripts: passed with no errors.
- Full Vitest suite: 56 files and 310 tests passed; 5 guarded database files and 21 tests were skipped in that command and then run separately.
- Guarded PostgreSQL suites: 5 files and 21 tests passed against a fresh local disposable database.
- Next.js 16.5.0 production build: passed and generated 99 pages after the security update; the full test suite and browser smoke also passed on that version.

## Portal and live-update status

Browser automation completed against the isolated production build. It covered all owner, manager, POS and Kitchen routes, portal boundaries, retired shift-route redirects, responsive widths, the exact room catalogue, a complete staff-attributed food/Kitchen transaction, and a complete one-time PIN-reset flow. The reports are gitignored local artifacts under `.tmp/development-test-weeks/`.

The application uses authorized incremental polling every five seconds with a 60-second recovery refresh. The database outbox and access boundaries passed their guarded PostgreSQL suite, and the browser runs showed no stale-state or update-endpoint errors. The run did not record commit-to-screen timestamps in two simultaneously open sessions, so a numerical live-refresh latency is not claimed.

## Unsupported or intentionally unavailable

- There is no authoritative debtor/contact-attempt model. The dataset records an outstanding order and minimal debt-related guest contact, but does not fabricate debt workflow rows.
- There is no item-level payment allocation, so split payments do not produce invented “quantity paid.”
- Production does not currently create authoritative inventory consumption links. Opening and receipt movements are genuine inventory records, but sale-consumption movements were not fabricated.
- A receiving shortage has authoritative receipt quantity and neutral notes, but no separate durable supplier-claim workflow.
- Live Gmail delivery remains unavailable until the four Vercel mail variables documented above are configured; the one-time token, expiry, replay rejection and new-PIN verification were tested without sending mail.
- The historical loader uses Prisma transactions, real foreign keys/exclusion constraints and the same database outbox triggers. Interactive authorization is covered separately by the route tests and disposable browser E2E journeys; numerical cross-session polling latency is still not measured.

No application screen contains hard-coded sample values, and the normal production seed/start path is unchanged.
