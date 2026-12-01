# Ajaleye Owner Portal — Operational Foundation and POS

Operational foundation for the Ajaleye hospitality platform. Dashboard values are calculated from persisted orders, refunds, payments, rooms, reservations, tables, inventory and reconciliation records. Empty databases show truthful zero and empty states.

## Architecture

- Next.js App Router + TypeScript
- PostgreSQL + Prisma
- Tailwind CSS with a custom Ajaleye token layer
- Zod server-side validation
- bcrypt password hashing and signed, HTTP-only session cookies
- Auth.js Google OAuth with verified-email account creation
- Lucide icons and CSS/SVG dashboard visualisation

## Run locally

1. Install Node.js 20+ and PostgreSQL.
2. Copy `.env.example` to `.env` and replace all example secrets and credentials.
3. Start PostgreSQL with `docker compose up -d postgres`, or provide a managed PostgreSQL URL.
4. Run `npm install`.
5. Run `npm run db:generate`, `npm run db:migrate`, and `npm run db:seed`.
6. Run `npm run dev`, then open `http://localhost:3000`.

## Google sign-in and sign-up

Create an OAuth 2.0 Web application in Google Cloud Console and add this development callback URL:

`http://localhost:3000/api/auth/callback/google`

For production, add `https://YOUR_DOMAIN/api/auth/callback/google`. Put the issued credentials in `.env` as `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`. Google authentication will not complete until these values and a reachable PostgreSQL database are configured.

Use the email/password supplied through `SEED_OWNER_EMAIL` and `SEED_OWNER_PASSWORD`. Seed creates only the property, outlets, and owner account; it never inserts financial demo records.

## Implemented operational core

- Normalized PostgreSQL models for outlet assignments, staff shifts/terminals, rooms, reservations, tables, orders/items, payments/refunds, inventory movements, reconciliation, notifications and audit logs.
- Migration: `prisma/migrations/20261015170000_operational_core/migration.sql`.
- Authenticated `GET /api/dashboard` with today, yesterday, week, month and custom date filters.
- Database dashboard totals that exclude cancelled orders and subtract refunds.
- Backend permission helper and accounting unit tests.
- Responsive `/owner/pos` sales overview calculated from completed database orders, payments, refunds and order items.
- Working `/owner/pos/new` sale entry with authenticated catalog loading and server-side validation.
- Transactional sale creation that records order items, payment state, inventory consumption, low-stock notifications and audit history together.
- Idempotency keys protect sale, payment and stock movement processing from duplicate submissions.
- Product category migration: `prisma/migrations/20261015230000_product_categories/migration.sql`.
- Responsive `/owner/money` Money Control page with the Owner sidebar, database-derived received-payment totals, explicit transfer/POS verification and settlement, room-credit separation, till balances, and a persisted cash-movement ledger.
- Money Control migration: `prisma/migrations/20261016090000_money_control/migration.sql`.
- Responsive `/owner/reconciliation` module with payment-method, outlet, shift/cashier and business-date comparisons, stored-record support, live payment-state fallback, discrepancy status, variance trend and unreconciled-item counts.
- Responsive `/owner/hotel` Hotel Performance module with Lagos-time date ranges, room-type filters, occupied-room-night calculations, refund-adjusted hotel revenue, ADR, RevPAR, occupancy trend, room status, check-ins/check-outs, bookings and room-type performance.
- Transactional `/owner/inventory/receive` workflow with supplier and goods-receipt records, calculated units/cost/value/profit, invoice uniqueness, idempotency, stock movements, inventory upserts, selling-price updates and audit logging.
- Inventory receiving migration: `prisma/migrations/20261019150000_inventory_receiving/migration.sql`.

## Remaining work

### Staff redesign: first seven pages

For local testing, `STAFF_DEVELOPMENT_PREVIEW=1` unlocks the built screens for `ST-BUILD-001` on localhost/127.0.0.1 without creating a shift. This is navigation/form exploration access; write APIs continue checking the actual duty and active shift through `operationalAllowed`. Other staff accounts and non-loopback hosts retain normal access checks. Disable this setting outside local development. Unbuilt sections remain locked.

`/staff/home`, `/staff/orders/new`, `/staff/orders`, `/staff/kitchen`, `/staff/indoor-bar`, `/staff/lounge` and `/staff/reception` use the shared responsive redesign. The fifteen navigation entries retain the same order; unavailable or unassigned sections are locked. New server routes enforce the active account, assigned outlet, shift freshness and relevant permission. Previous open shifts must be reviewed and closed before a new shift starts.

Migration `20261022090000_staff_redesign` adds hashed quick PINs, service location, origin device and line production destinations. Each order requires a short-lived, single-use staff verification. First-time PIN setup requires the account password. Orders preserve original staff, shift and device, accept stable idempotency IDs and derive current prices on the server.

Kitchen production is stored as append-only `AuditLog` events per item. Extra production creates `VarianceCase` records; kitchen-only entries and service exception requests create management notifications. Owner Kitchen and Approvals pages expose these records, and the Kitchen view refreshes periodically. No separate manager portal or operational-exception resolution workflow is introduced here.

Open-page offline submissions use an IndexedDB outbox and retain the original event ID, occurrence time and shift. Automatic retries run within the redesigned shell. Expired verification requires a new PIN check; records from a closed shift need a subsequent authorized recovery workflow. Full offline cold-start/PWA support, encrypted local storage and signed QR batch recovery are not implemented. Do not clear browser data while pending records exist.

Reception supports authentic reservations, overlap checks, room assignment, check-in, settled posted-bill checks before checkout and cancellation requests. Debtor creation remains unavailable until the debt ledger and approval workflow are implemented. Room-rate configuration is displayed separately from posted room charges. Laundry, hall, staff payments, debtors and settings remain later delivery sections; daily assignments currently use the existing outlet assignment and active shift rather than a separate manager roster table.

Validation: `npm test`, `npm run build`, and isolated browser layout checks at 360/390/768/1280/1536 widths. Optional browser-check scripts use the temporary Playwright installation at `.tmp/browser-tools` and do not insert operational records.

Reservation/check-in, table sessions, stock counts, discrepancy investigation/resolution workflows, reporting and WebSocket event fan-out remain subsequent implementation phases. Their reserved dashboard links must not be treated as completed features. Production OAuth, recovery email, hosted PostgreSQL, distributed rate limiting/event fan-out, file storage and payment-provider integrations require external accounts or credentials.

## Remaining production setup

- Provision managed PostgreSQL and production secrets.
- Configure transactional email before enabling account recovery.
- Configure a WebAuthn relying party before enabling passkeys.
- Add distributed rate limiting (for example, Redis) for multi-instance deployment.
- Replace flattened reference-photo crops with licensed original photography when supplied.
