# Cash-handover follow-up implementation results

Date: 2026-11-03

## Data model and migration

The implementation extends `CashHandoverAction` into a durable, versioned request with `PENDING`, `RESPONDED`, `SUPERSEDED`, and `OBSOLETE` states, request idempotency, payload hashing, and lifecycle timestamps. The new append-only `CashHandoverResponse` stores the property, handover, exact request, original cashier, responding employee, response type, prose or recount in integer minor units, optional denominations, proof reference, submission time, late flag, idempotency data, and version.

Migration `20261103170000_cash_handover_followups` backfills existing action ownership and deterministic legacy request keys without inventing assignments or responses. It creates the response table, foreign keys, indexes, proof uniqueness, and actor-scoped idempotency uniqueness. No production or remote migration was run.

## Request and response lifecycle

- An assigned manager creates an idempotent recount or explanation request.
- A later request of the same type supersedes the earlier pending request; history is retained.
- Owner revocation or reassignment supersedes pending requests belonging to the old assignment.
- The original cashier may answer a valid request after shift close. The closed shift is not reopened.
- The first answer moves a pending request to `RESPONDED`. Further submissions are dated append-only addenda or recounts.
- Responses received after supersession or completion are retained with `late=true`; they do not reopen the duty or restore manager access.
- Receipt confirmation is blocked while a follow-up remains pending. A response never confirms receipt, resolves a discrepancy, changes expected/submitted cash, or mutates sales, payments, drawer movements, or prior counts.
- Multiple recount rounds are represented by separate manager requests and separate cashier responses. A cashier recount never becomes a manager count.

## Staff and manager controls

My Shift now includes a responsive **Handover follow-up** section. It lists only requests for handovers submitted by the verified employee through the current POS identity. It shows safe request context and the employee's own response history. Explanation responses, recounts with optional denominations, and dated addenda are supported.

The assigned-manager handover detail now shows request state and authorized response history, and supports recording another independent manager count. Queue rows remain amount-free and no browser-side property-wide filtering was introduced.

New endpoints:

- `POST /api/staff/handover-followups/verification`
- `POST /api/staff/handover-followups`

Changed endpoints/loaders:

- `GET /api/staff/personal` adds an explicitly allowlisted cashier follow-up projection.
- `POST /api/manager/cash-handovers` adds idempotency for follow-up requests.
- Assigned-manager detail adds explicitly selected count/request/response history.

## Authorization rules

Cashier response proof is purpose-bound to `HANDOVER_FOLLOWUP`, expires after five minutes, and is bound to employee, property, handover, exact request, POS account, and device context. The server derives the employee from the original handover and verifies the employee's active individual account and password. A shared POS account, client-supplied employee ID alone, another employee, an inactive account, a wrong property/POS/device/request, or an expired proof cannot authorize a response.

Authorization and current lifecycle state are rechecked inside a serializable transaction before response creation. Proof use is durable through the unique verification JTI. Actor/key/payload retries return the original permitted result; changed payload reuse is rejected. Current assignment checks continue to govern manager access, so responses cannot restore a former verifier's access.

Notifications and general audit descriptions are neutral and contain no cash amounts or cashier prose. Queue and personal-list projections use field allowlists; manager counts are not sent to the cashier follow-up projection, preserving blind recounting.

## Tests and actual results

- Full Vitest suite: **26 files, 140 tests passed**.
- New focused tests cover closed-shift response without reopening, original attribution, wrong POS denial, denomination validation, response idempotency, changed-payload rejection, late append-only responses, neutral notifications/audits, proof binding, and proof expiry.
- Existing assigned-handover, owner assignment, staff shift-close, authorization, financial-boundary, order, payment, and personal-data regression tests passed.
- TypeScript: `npx tsc --noEmit` passed.
- Prisma: `prisma format`, `prisma validate`, and `prisma generate --no-engine` passed using a non-production placeholder PostgreSQL URL. Prisma emitted only the existing package configuration deprecation warning.
- Targeted lint for the new follow-up service, proof, APIs, component, and tests passed. Including the pre-existing consolidated `StaffPersonalPages.tsx` still reports existing React hook/unescaped-entity lint debt; that unrelated file-wide debt was not rewritten.
- Production build: `npm run build` passed, including TypeScript, page-data collection, and all 81 static pages.

## Remaining database and deployment checks

No disposable PostgreSQL `DATABASE_URL` was available. The migration was not applied and database-backed tests were not run. Before deployment, apply both handover migrations to a disposable PostgreSQL database and verify:

- legacy action backfill and all foreign/unique constraints;
- concurrent cashier response versus request supersession;
- response versus reassignment/revocation;
- duplicate proof and idempotency races;
- confirmation versus a concurrently created pending request;
- migration rollback/recovery procedure and query plans for the new indexes.

Mocked serializable-transaction tests are not claimed as real PostgreSQL concurrency validation.

## Remaining limitations

- Owner discrepancy resolution and write-offs remain unavailable.
- Historical handovers are not assigned or given fabricated responses.
- Device binding uses the available POS/session identifier; registered-device infrastructure was not added.
- Notifications are database records only; no real-time push infrastructure was added.
- Accounts without a usable individual password cannot create the fresh proof and are not bypassed.
- There is no general credential-management or general clarification replacement in this phase.

## Recommended next integration step

Run the two handover migrations and concurrency suite against disposable PostgreSQL, then implement owner-authorized discrepancy resolution as a separate, auditable lifecycle that consumes—but never rewrites—the immutable submission, manager counts, cashier responses, and receipt record.
