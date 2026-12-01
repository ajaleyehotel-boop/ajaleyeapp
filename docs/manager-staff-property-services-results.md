# Manager–Staff Property Services Results

Date: 6 November 2026

## Result

Rooms, laundry and the single-hall workflow now use durable operational state, existing verified staff actors, delegated manager permissions, operational tasks, targeted notifications and the PostgreSQL live-update outbox. No deployment, remote migration or production-data change was performed.

Migration: `20261106200000_property_services_workflows`.

The disposable migration run identified two pieces of prior schema drift: `LaundryEvent` and `RoomServiceState` existed in Prisma but had never been created by migration history. The new migration creates them explicitly instead of assuming they exist.

## Rooms

Reservation, occupancy, cleaning, maintenance and readiness remain separate:

- `Reservation.status` continues to represent the guest booking/stay lifecycle.
- `Room.status` continues to represent occupancy/physical availability.
- `RoomServiceState` separately records readiness, housekeeping and maintenance state with optimistic versioning.
- `RoomServiceEvent` records the responsible verified employee, linked task, outcome, note, proof reference and timestamp as append-only history.

Reception reservation creation, reassignment, check-in and check-out now use versioned conditional writes. Check-out still requires existing Reception POS clearance and moves physical room status to cleaning; it does not declare housekeeping complete.

PostgreSQL now enforces a half-open active-stay exclusion constraint for `PENDING`, `CONFIRMED` and `CHECKED_IN` reservations. Overlapping stays for the same room are rejected even under concurrent transactions. Adjacent stays where one checkout equals the next check-in remain valid.

Managers use the existing operational-task drawer on Rooms to assign room-readiness, housekeeping, maintenance or guest-request work to an eligible on-shift employee. Staff acknowledge, start and complete their assigned task through the existing staff workspace. Completion records separate room-service evidence; it does not rewrite reservation or payment evidence.

### Configuration validation

The manager Rooms page now reports configured counts against the required mix:

| Room type | Required |
| --- | ---: |
| Standard | 8 |
| Executive | 10 |
| Suite | 1 |
| Total | 19 |

The report uses actual configured `Room` and `RoomType` rows. The previous synthetic `STD-01`/similar fallback identifiers were removed. If the configured total or type mapping differs, the page reports the exact discrepancy and requires an explicit mapping. It never invents room numbers, renames rooms, deletes rooms or merges reservations.

## Laundry

`LaundryServiceRate` is the authoritative property/service/item price catalogue. `LaundryOrderItem` stores the selected catalogue row plus immutable item name, unit-price and total snapshots. Staff order creation is enabled only when an active configured catalogue row exists; otherwise the UI keeps creation unavailable with neutral configuration wording. No sample prices or seed transactions were added.

Authorized staff can see the configured price needed to receive the transaction. Manager loaders select only reference, source, items/count, service, stage, clearance status, due time and responsible actors; they do not select or return price/amount fields.

The durable actor sequence is:

1. `RECEIVED` records the receiving employee and initial count.
2. `ITEM_COUNT_CONFIRMED` records a separately verified confirmation action.
3. `PROCESSING_STARTED` records the employee advancing washing/ironing.
4. `READY` records readiness responsibility.
5. `DELIVERED` records the delivery actor and remains blocked until Reception POS payment clearance.
6. `INCIDENT` records damage/missing-item evidence and appears in manager follow-up without exposing staff prose broadly.

Processing cannot begin before item-count confirmation. Every stage uses current version/state checks. Laundry events are append-only and actor/idempotency scoped. Incidents link to the existing operational-task workflow for manager assignment and staff execution; completing a follow-up task does not automatically change laundry stage or payment status.

## Single hall

Staff may submit hall enquiries and manager-follow-up requests. The server always stores staff-created records as `ENQUIRY`, even if a client attempts to submit `CONFIRMED`. Staff cannot reserve or confirm the hall.

An individually authenticated manager must have delegated `hall.booking.manage` permission to create, edit, place a tentative hold, confirm or cancel. Manager role alone is insufficient. The manager workspace now includes these controls and the existing task drawer supports confirmed event/setup/service work.

The hall lifecycle is:

- `ENQUIRY`: does not block availability.
- `TENTATIVE`: blocks availability for 24 hours through `holdExpiresAt`.
- Expired tentative holds are changed to cancelled inside the serialized manager booking transaction before a new hold/confirmation is attempted.
- `CONFIRMED`: blocks availability until cancelled/completed.
- `CANCELLED`/`COMPLETED`: do not create new availability holds.

PostgreSQL enforces a half-open exclusion constraint for overlapping tentative and confirmed bookings. Manager mutations also take a transaction-scoped advisory lock for the single hall. Exactly one active Hall row must exist; zero or multiple active halls leave booking actions unavailable instead of choosing one silently.

Confirmation uses authoritative existing `HallPayment` allocations. `HALL_CONFIRMATION_MINIMUM_PERCENT` must be configured to a whole percentage from 1–100. If absent or invalid, confirmation remains unavailable. Managers cannot create a payment, mark payment received or bypass the configured threshold through this workflow.

Food/drink event orders continue to use the existing `Order.hallBookingId` relationship and production routing: food routes to Kitchen, drinks route to the selected Indoor Bar or Lounge context, and intended payment normally routes to Reception. Indoor Bar table rules are unchanged and no table number is introduced there. Original ordering, production, service and cashier attribution remain separate.

`HallBookingEvent` preserves manager/staff booking actions as append-only idempotent history.

## Live updates and notifications

Committed reservation, room, room-service, laundry, hall-booking and hall-clearance changes emit minimal `OperationalEvent` rows in the same transaction. Signals contain references/status versions only and reuse the existing five-second authorized polling transport. Manager, staff and owner data is refreshed through their existing safe loaders; financial detail is never added to a manager event.

Operational tasks and notifications remain targeted to the assigned employee/manager. They contain no prices, payment amounts or unnecessary guest contacts.

## Tests and actual results

### Disposable PostgreSQL 16.15

The corrected migration applied successfully to the dedicated loopback disposable database. All **25 migrations** are current.

Database-backed property-service suite: **5/5 passed**. It verified:

- active room-overlap rejection and adjacent-stay acceptance;
- stale room-state version rejection;
- overlapping enquiries remain possible;
- two concurrent overlapping tentative holds produce exactly one winner;
- durable laundry price snapshots and independent event actors;
- room task delivery targets the assigned employee rather than another staff account.

The migration was initially rejected because `tstzrange` is not immutable for Prisma’s timestamp columns; it was corrected to `tsrange`. A second disposable attempt exposed the previously unmigrated `LaundryEvent`/`RoomServiceState` models; the migration was corrected to create them. Only the disposable failed attempts were marked rolled back. No previously successful migration history was rewritten.

### Application checks

- Property policy/boundary tests: **9/9 passed**.
- Staff hall authority regression: passed; a client request for `CONFIRMED` was stored as `ENQUIRY`.
- Full Vitest suite: **37 files passed, 5 guarded database files skipped; 184 tests passed and 18 skipped**. The property PostgreSQL suite was executed separately above and passed 5/5.
- Prisma formatting and schema validation: passed.
- Prisma client generation with `--no-engine`: passed for types.
- TypeScript `tsc --noEmit`: passed.
- Targeted ESLint for property-service routes, loaders, controls and tests: passed with no errors or warnings.
- Next.js 16.4.1 production build: passed with exit code 0; TypeScript completed, `/api/manager/property-services` compiled as dynamic, and 87 static pages were generated.

## Configuration gaps and limitations

- The actual deployed room mix was not queried or changed. The manager page will validate its own authorized property records after migration. Any mismatch requires an explicit room mapping decision.
- No laundry catalogue rows were fabricated. Until authorized management configures real `LaundryServiceRate` rows, new laundry creation remains unavailable.
- No catalogue-administration UI was added in this phase; catalogue rows require the existing controlled database/configuration process or a later owner-authorized control.
- Hall confirmation remains unavailable until `HALL_CONFIRMATION_MINIMUM_PERCENT` is explicitly configured.
- Historical audit-only laundry actors are not converted into durable events because they cannot be attributed reliably.
- Existing overlapping room reservations or tentative/confirmed hall records must be reviewed before migration; the exclusion constraints intentionally fail rather than silently merge, cancel or move them.
- Browser automation with separate manager, Reception, laundry and hall staff accounts was not available. Staging still needs those test-account journeys.
- No general room-number configuration, write-off, payment-override or hall financial control was added.

## Recommended next step

Before deployment, run the migration against a disposable copy of representative data, resolve any genuine pre-existing overlaps explicitly, configure the real laundry catalogue and hall clearance percentage, verify the room mapping report, and perform multi-account staging journeys for Reception, housekeeping, laundry, hall management, Kitchen, bar/lounge and Reception POS.
