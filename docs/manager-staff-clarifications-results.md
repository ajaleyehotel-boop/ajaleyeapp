# Manager–Staff Clarifications Results

## Outcome

Operational discrepancy cases now use the existing `VarianceCase` as the single exception record. Cases are linked to authoritative order, order-item, production-ticket, production-event and payment records. Staff explanations, addenda and manager decisions are durable and append-only. Operational review remains separate from owner-authorized financial decisions.

No deployment or remote migration was performed.

## Detection rules

| Rule | Trigger | Timing and safeguards |
| --- | --- | --- |
| Production quantity mismatch | A production ticket reaches `READY` or `COLLECTED` and usable prepared quantity differs from the ordered snapshot | Open or partially prepared work is not a discrepancy. Usable prepared quantity is prepared minus rejected and waste quantities. |
| Kitchen-only production | An authoritative kitchen-only production event requires review | It is linked directly to its production evidence; no order or payment is fabricated. |
| Ready/served without production | A final production ticket, or a completed service order, lacks the expected authoritative production evidence | The detector does not infer evidence from audit prose. |
| Settlement overdue | Completed service remains unsettled beyond `OPERATIONAL_SETTLEMENT_GRACE_MINUTES` | Disabled when the setting is absent, invalid or non-positive. Complimentary and room-charge states are not described as cash, and payment amount is never converted into “quantity paid.” |
| Cancellation after preparation | An order is cancelled after authoritative preparation evidence exists | Cancellation and preparation remain independent evidence. |
| Extras, waste and remakes | An authoritative production event of the corresponding type is recorded | Each source event/version is reviewed independently. |
| Synchronization conflict | Reserved but not automatically detected | No authoritative synchronization-conflict record currently exists. Audit prose and client online state are not treated as evidence. |

Detection can run after relevant authoritative staff operations and through an authorized manager scan. The open-case key is property, rule, source and source version, backed by a PostgreSQL partial unique index. Historical audit descriptions are not interpreted or automatically resolved.

## Data model and migration

Migration: `20261106170000_operational_discrepancies`.

`VarianceCase` was extended rather than replaced. It now records the detection rule, immutable source identity/version, structured nonfinancial evidence, source relationships, required financial-review flag, detection time and optimistic version. Optional order/outlet/staff links allow legitimate kitchen-only evidence without fabricated sales records.

New linked records are:

- `VarianceCaseRespondent`: required employee and response state.
- `VarianceCaseResponse`: immutable initial explanation or dated addendum, with actor, idempotency and verification references.
- `VarianceCaseDecision`: append-only manager operational decision or financial escalation.

Database triggers prevent response and decision updates/deletes. A respondent may submit only one initial response; later corrections are addenda. Foreign keys preserve source evidence, and transaction checks enforce property and reviewer constraints.

## Authorization and workflow

Staff access requires the employee’s active individual account, a fresh personal verification proof, the `variance.explain` permission, property scope and respondent membership. A shared POS identity cannot respond. Each employee receives only their assigned cases. Other required employees’ prose remains hidden until that employee submits their own initial response.

Managers receive no authority from the `MANAGER` role alone. Existing delegated permissions are required:

- `variance.detect` to run detection.
- `variance.request_explanation` to add required respondents.
- `variance.review` to record an operational resolution or dismissal.
- `variance.escalate_financial` to refer a case for owner-authorized financial handling.

A manager who is a required respondent cannot review the case. Manager decisions do not rewrite production, order, service or payment evidence. Refunds, discounts, write-offs and expenditure decisions are not implemented here; escalation only marks the need for separate authorized financial review.

Requests, responses and decisions use expected versions, idempotency keys and serializable transactions. Same-key retries do not create duplicate records; conflicting payloads are rejected. Notifications are targeted and neutral and contain no amounts or explanation prose.

## Connected pages

- Staff Clarifications now lists only accessible cases, supports an immutable initial explanation and dated addenda, and shows safe structured context.
- Manager Clarifications supports authorized detection, explanation requests, operational review, dismissal and financial escalation.
- The manager attention queue includes open clarification states with neutral summaries.

Evidence uploads remain unavailable because the repository has no secure, scoped attachment workflow. No additional sidebar page or visual redesign was introduced.

## Data boundaries

Manager and staff projections use explicit allowlists. They expose references, operational quantities, stages, respondent state and timestamps. They exclude prices, payment amounts, totals, financial impact, financial nested relations, guest contacts and unrelated audit metadata. Staff explanation prose is not copied into general audit or notification text.

## Checks and actual results

- Prisma formatting: passed.
- Prisma schema validation: passed.
- Prisma client generation with `--no-engine`: passed.
- Dedicated PostgreSQL 16.15 migration apply: passed; the complete history, including the new migration, applied to the disposable database.
- Database-backed discrepancy suite: 1 file, 3 tests passed. It verified duplicate-open-case rejection, immutable initial explanations, append-only addenda and duplicate-intent constraints.
- Full Vitest suite: 33 files passed and 3 database-only files skipped by their environment guards; 168 tests passed and 10 skipped. The discrepancy database suite was run separately with its disposable database variable and passed.
- TypeScript: passed.
- Targeted ESLint: passed.
- Production build: passed; 86 static pages generated and the manager/staff clarification APIs compiled.

The skipped full-suite cases are environment-guarded database suites, not mocked passes. Production and task database suites were validated during their respective completed phases; this phase reran the new discrepancy database suite.

## Remaining limitations and policy decisions

- Each deployment must explicitly configure and approve `OPERATIONAL_SETTLEMENT_GRACE_MINUTES`; the overdue-settlement rule is safely disabled otherwise.
- There is no scheduler in this phase. Event-triggered detection and the delegated manager scan are available; a future background runner may call the same detector.
- Service completion is based on the current authoritative completed order/service state. Legacy audit-only service narratives are not promoted into evidence.
- Synchronization conflicts remain unavailable until a durable authoritative conflict record exists.
- Financial impact calculation and financial disposition remain owner-authorized future work.
- Secure evidence attachments remain unavailable.
- Existing historical cases are preserved and are not guessed, backfilled or auto-resolved.

## Recommended next step

Approve the property-specific settlement grace policy, configure delegated clarification permissions, and add a scheduled invocation of the existing detector. After that, introduce owner-only financial assessment linked to a case without changing its operational evidence or manager decision history.
