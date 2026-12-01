# Assigned Cash-Handover Verification Results

**Completed:** 3 November 2026  
**Scope:** Durable submission snapshots, owner-controlled verifier assignment, assignment-scoped manager counting and receipt. No deployment, remote migration, or production-data change was performed.

## Data model and migration summary

Migration: `prisma/migrations/20261103120000_assigned_cash_handovers/migration.sql`

The migration adds:

- `CashHandover`: immutable submission snapshot linked to property, shift, submitting cashier, POS account, terminal, optional device, submission time, expected cash, submitted cash, source payment/movement references, status, and optimistic-lock version.
- `CashHandoverAssignment`: durable owner-created assignment with assigned manager, assigning owner, timestamps, revocation/reassignment reason, status, and version.
- `CashHandoverCount`: append-only independent counts with optional denominations and stored expected/submitted differences.
- `CashHandoverAction`: linked recount or explanation requests.
- `CashHandoverReceipt`: one final receipt per handover, linked to assignment and count, including actual received cash, retained discrepancies, explanation, decision, review status, idempotency hash/key, and consumed verification proof ID.

Database constraints include one handover per shift, one receipt per handover/assignment/count, unique proof consumption, actor-scoped idempotency, and a PostgreSQL partial unique index permitting at most one `ACTIVE` assignment per handover.

Existing shift rows and audit logs are not backfilled. Historical records remain available to existing owner oversight paths but do not become assigned handovers because their original snapshot and assignment cannot be proven reliably.

## Assignment and receipt lifecycle

1. Verified staff shift close calculates expected cash from authoritative opening cash, payments, refunds, and classified drawer movements.
2. The same serializable transaction closes the shift and creates one durable `CashHandover` snapshot. The client cannot provide authoritative expected cash.
3. The handover remains `PENDING_ASSIGNMENT` until an owner explicitly assigns an eligible independent manager.
4. The assigned manager sees an amount-free queue scoped in the database by property, manager, and assignment.
5. Opening an active assignment returns cashier/POS/shift context but keeps amounts hidden until the manager records a blind independent count.
6. After the count is stored, the same assigned manager may retrieve the expected/submitted/count comparison for that handover only.
7. Recount and explanation requests are append-only actions and generate neutral, targeted notifications without amounts.
8. Final receipt requires a fresh five-minute manager/password proof bound to manager, property, handover, device, and unique proof ID.
9. Confirmation atomically claims the active assignment, stores the receipt, completes the assignment, updates handover receipt status, preserves any discrepancy as `OPEN`, updates only the shift close status, and writes neutral audit evidence.

Receipt confirmation does not alter payments, sales, the submitted snapshot, original cashier attribution, ordering-staff attribution, or approve a shortage/write-off.

## Owner assignment control

The existing owner oversight section now contains a minimal assignment table and controls backed by `/api/owner/cash-handovers`.

- Only an active owner may list amounts or change assignments.
- Eligible verifiers must be active, same-property individual `MANAGER` accounts. The owner-created assignment supplies the narrow verification authority; it does not grant reporting access.
- The submitting cashier is excluded.
- Assignment, revocation, and reassignment are versioned and run in serializable transactions.
- No manager can create or change their own assignment.
- If no eligible independent verifier exists, the handover remains pending.

## Manager controls connected

The charcoal responsive Cash Handovers workspace now supports:

- Assigned queue with reference, cashier, shift, POS, submitted time, status, and follow-up indicator—no amounts.
- Assignment-scoped detail opening.
- Blind first independent count.
- Optional denomination payload validation in integer minor units.
- Post-count comparison.
- Request recount.
- Request explanation.
- Fresh individual password verification.
- Confirm actual receipt with discrepancy explanation when required.

Completed, revoked, or reassigned duties cannot open financial detail. Completed rows may remain in the nonfinancial queue history.

## Access rules

| Action | OWNER | Assigned authorized MANAGER | Other MANAGER | Shared POS account | Submitting cashier |
|---|---:|---:|---:|---:|---:|
| View owner oversight amounts | Allow | Deny | Deny | Deny | Deny |
| Assign/revoke/reassign | Allow | Deny | Deny | Deny | Deny |
| View assigned queue | Not through manager actor | Allow, own assignments only | Empty/deny | Deny | Deny |
| Open financial detail before count | Not applicable | Context only; amounts blind | Deny | Deny | Deny |
| Open comparison after count | Not applicable | Allow while assignment active | Deny | Deny | Deny |
| Record count/follow-up | Not through manager actor | Allow while active/current | Deny | Deny | Deny |
| Confirm receipt | Not through manager actor | Allow with fresh bound proof | Deny | Deny | Deny |

Role and property membership alone remain insufficient.

## Security and consistency controls

- Every manager query includes assignment, manager, property, status, and independence checks on the server.
- Queue queries select only assigned rows and never load all property handovers for browser filtering.
- Counts, assignment changes, revocations, confirmations, receipt creation, proof consumption, and audit creation use serializable transactions plus versioned conditional updates.
- A concurrent revocation/confirmation can claim the active assignment only once.
- Same actor/key/payload retries return the existing receipt only while the assignment relationship still permits that retry; changed payloads are rejected.
- Verification proof IDs and receipt/assignment uniqueness prevent duplicate receipts and proof reuse.
- Financial amounts are absent from manager queue rows, notifications, manager-visible audit descriptions, generic errors, and completion responses.
- Error messages do not include passwords, proofs, SQL, or amount payloads.

## Tests and actual results

- `npm test`: **passed — 24 files, 130 tests**.
- New mocked/unit coverage includes:
  - Manager role without assignment denied.
  - Assigned manager detail permitted and other/revoked assignment denied.
  - Cross-property/ineligible assignment denied.
  - Inactive/unauthorized/shared-POS manager actor denied through centralized authorization tests.
  - Submitting cashier cannot be assigned.
  - Completed assignment no longer exposes detail amounts.
  - Amount-free queue and neutral assignment notifications.
  - Blind first count and post-count comparison.
  - Integer denomination validation.
  - Shortage retained with open discrepancy review.
  - Explanation required before shortage confirmation.
  - Same-payload idempotent retry and changed-payload rejection.
  - Concurrent revocation/confirmation conditional-update failure.
  - Blocked paths do not invoke receipt/audit writes.
  - Original cashier identity preserved and no payment/order mutation service exists in the receipt transaction.
  - Existing verified staff submission and Phase 0 financial-boundary tests remain passing.
- `npx prisma validate` with a local placeholder PostgreSQL URL: **passed**; this validates schema syntax without connecting or applying migrations.
- `npx prisma generate --no-engine`: **passed**. Standard generation initially encountered a local Windows engine-file rename `EPERM`; type generation succeeded with `--no-engine`.
- `npx tsc --noEmit`: **passed**.
- Targeted ESLint for all changed TypeScript/TSX files: **passed**. Prisma schema was not linted because it is outside the ESLint configuration.
- `npm run build`: application compilation **passed**; the environment then failed at its TypeScript-worker stage with `spawn EPERM`. Standalone TypeScript checking passed.

## Unverified database and concurrency checks

`DATABASE_URL` is unavailable. Therefore:

- The migration was not applied to any database.
- No database-backed integration test was run.
- PostgreSQL partial-index behavior, foreign keys, serializable rollback, uniqueness conflicts, and real concurrent transaction races remain unverified.
- No claim is made that deployed historical shifts can be converted.

Before deployment, apply the migration to a disposable PostgreSQL database and test simultaneous confirm/revoke, confirm/reassign, duplicate count, duplicate proof, and duplicate idempotency requests with real transactions.

## Remaining limitations

- Historical shift submissions are intentionally not converted into durable handovers.
- Recount/explanation requests are durable and notify the cashier, but a dedicated cashier response UI is not added in this phase; the existing handover remains in follow-up status until operational follow-up and a subsequent manager count/explanation.
- Denominations are accepted and validated by the API, but the manager UI currently provides the total-count field only; denomination-entry UI can be added without changing the model.
- Discrepancy review is preserved as a separate receipt review status. Resolution/write-off workflow is intentionally not implemented.
- Manager accounts authenticated only through Google and without a local password cannot generate the required fresh confirmation proof until an approved credential-management flow supplies one.
- Repository-wide unrelated lint debt was not addressed. The prior full-lint baseline remains separate from this task.

## Next recommended integration step

Add the cashier-side linked follow-up response/recount screen and an owner-authorized discrepancy resolution workflow. Keep discrepancy resolution separate from receipt, settlement, payment mutation, and write-off approval.
