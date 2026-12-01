# Manager–Staff Phase 0 Results

**Completed:** 3 November 2026  
**Scope:** Authorization hardening and manager-safe data boundaries only. No deployment, remote data change, or migration was performed.

## Findings verified or corrected

The audit was checked against the current repository before implementation. Its original endpoint findings were valid, but several fixes were already present in the working copy when Phase 0 began:

- `dashboard`, `reports`, `money`, and `sales` financial loaders already required an active `OWNER` through `requireOwnerFinancialAccess`.
- Inventory receipts, purchase orders, money movements, and payment settlement already used owner authorization and property-scoped resource queries.
- Legacy `/api/pos/sales` writes were already retired; verified staff routes remain the supported transaction path.
- `/api/pos/catalog` was already owner-only. Staff catalogue prices remain available through the verified staff operational services where needed for order taking.
- `/api/notifications` already scoped rows to the account/property and projected neutral manager text instead of returning stored title/body.
- Google sign-in already allowed only an existing active owner in production. Demo owner provisioning was non-production-only, explicit, and disabled unless `ALLOW_DEMO_GOOGLE_OWNER_PROVISIONING=true`.
- `manager/reservations` already redirected to the manager-safe room workspace instead of re-exporting an owner page.

Additional gaps found and corrected in this phase:

- Supplier creation still accepted `MANAGER`; it is now owner-financial-only.
- Manager dashboard activity returned stored audit descriptions. It now selects structured fields and generates a neutral operational summary.
- Guest follow-up returned stored audit descriptions/timeline text and full phone numbers. It now builds summaries from trusted action/entity fields and returns masked contacts only.
- Room projections returned full guest phone numbers. They now return only masked values.
- Cash handover lists and confirmation treated `MANAGER` role plus property membership as assignment. The schema has no authoritative handover assignment record, so manager amount reads and confirmations now deny by default. Owner oversight remains available through an independently owner-authorized loader.
- The cash-handover policy now explicitly rejects missing/mismatched assignments and self-verification.

## Changed files and endpoints

### Policies and projections

- `src/lib/staff-cash-policy.ts` — explicit assigned-verifier and self-verification policy.
- `src/lib/manager-safe-data.ts` — reused as the allowlisted projection boundary.
- `src/lib/manager-dashboard.ts` — no raw audit descriptions in manager props.
- `src/lib/manager-rooms.ts` — masked guest phone values.
- `src/lib/manager-guest-followup.ts` — neutral audit summaries, allowlisted due date, masked contacts.
- `src/lib/manager-orders.ts`, `manager-kitchen.ts`, `manager-bar-lounge.ts`, `manager-laundry.ts`, `manager-staff.ts`, `manager-clarifications.ts`, `manager-hall.ts`, and `manager-profile.ts` — raw audit/free-text evidence replaced by structured operational summaries; hall contact is masked.
- `src/lib/manager-inventory.ts` and `manager-purchase-requests.ts` — arbitrary notes/comments and supplier contact fields are not projected into manager views; quantity/status fields remain.
- `src/lib/manager-cash-handovers.ts` — owner authorization before financial handover reads; no client-supplied identity.
- `src/app/manager/(protected)/cash-handovers/page.tsx` — loader derives identity from server authorization.

### HTTP/server action boundaries

- `POST /api/purchasing/suppliers` — changed from OWNER/MANAGER to owner-financial-only.
- `POST /api/staff/personal` `READ_HANDOVERS` — rejects property-wide manager reads because no assignment can be proved.
- `POST /api/staff/personal` `CONFIRM_HANDOVER` — rejects confirmation when no authoritative assignment can be proved; role alone is insufficient.

The following reviewed endpoints remain owner-only: `GET /api/dashboard`, `GET/POST /api/inventory/receipts`, `GET/POST /api/purchasing/orders`, `POST /api/money/movements`, `PATCH /api/money/payments`, and owner legacy catalogue access. `/api/pos/sales` remains retired with no write.

## Access matrix

| Action | OWNER | MANAGER | Verified staff employee | Shared POS account alone |
|---|---:|---:|---:|---:|
| Financial dashboard/reports/sales/money | Allow | Deny | Deny | Deny |
| Receipt catalogue/cost read and receipt mutation | Allow | Deny | Deny in Phase 0 | Deny |
| Purchase-order costs/expenditure actions | Allow | Deny | Deny | Deny |
| Supplier creation | Allow | Deny | Deny | Deny |
| Cash movement/payment settlement | Allow | Deny | Deny | Deny |
| Manager operational quantity/status views | Allow | Allow | Not applicable | Deny |
| Staff catalogue prices for order taking | Oversight path | Only through a valid staff actor where applicable | Allow with purpose, permission, duty, shift, outlet and terminal checks | Deny |
| Staff order/payment writes | Deny by role alone | Deny by role alone | Allow through verified, single-use employee proof | Deny |
| Cash-handover exact amounts | Owner oversight | Deny until assigned by a durable record | Own shift/submission only | Deny |
| Cash-handover confirmation | No implicit transaction authority | Deny until assigned by a durable record | Deny unless a future explicit assignment policy authorizes it | Deny |

OWNER remains an oversight identity. The Phase 0 changes do not grant owners order creation or staff payment-taking authority.

## Financial and contact-data protections

- Manager JSON/server-component projections use explicit fields and do not spread financial database rows.
- Stored notification and audit prose is not used as manager display text where it may contain amounts, contacts, or secrets.
- Nested manager audit metadata is allowlisted; amount, guest, credential, and arbitrary nested objects are excluded.
- Manager room and guest follow-up views receive masked phone values, not full values later hidden in the browser.
- Sensitive reviewed endpoints use request-time authorization and private/no-store responses where applicable. Next.js route handlers are not cached by default; no shared user/role cache was added.
- Public errors remain generic and do not include SQL, submitted credentials, tokens, or sensitive payloads.

## Tests run and actual results

- `npm test`: **passed — 22 files, 115 tests**.
  - Includes unauthenticated/inactive account denial, manager and POS denial from owner finance, cross-property policy, owner access, explicit handover assignment and self-verification, blocked financial writes with no transaction, wrong-purpose/device/POS verification, reused proof, legitimate staff order/payment access, original employee/cashier separation, masked contacts, neutral audit text, and nested metadata exclusion.
- `npx tsc --noEmit`: **passed**.
- Targeted ESLint for every changed source/test file: **passed**.
- `npm run lint`: **failed on pre-existing unrelated files — 35 errors and 1,163 warnings**. Examples include `.tmp/staff-visual/app.js`, ref access during render in `StaffRemainingShared.tsx`, and synchronous state updates in effects in staff settings/workspace components. No targeted changed file produced an error.
- `npm run build`: application compilation **passed**; the build then stopped at `Running TypeScript ...` with environment error `spawn EPERM`. Standalone TypeScript checking passed separately.
- `DATABASE_URL`: **unavailable**. No database integration or migration-status check was claimed or performed.

## Remaining limitations

- There is no first-class, durable cash-handover assignment model. Manager handover amount access and confirmation are intentionally unavailable until assignment can be proved. No assignment was inferred or invented.
- Legacy staff server actions remain a consolidation concern. The current supported order/payment and personal shift workflows use verified actor services; unused legacy entry points should be removed after caller migration is confirmed.
- Database state, constraints, deployed roles, and cross-property integration behavior remain unverified without a non-production `DATABASE_URL` and representative fixtures.
- Repository-wide lint debt and the local build worker `EPERM` must be resolved or reproduced in CI before deployment.
- Operational projections still infer some workflow state from audit records because later-phase first-class workflow models do not yet exist.

## Migration requirement

No migration is needed for these Phase 0 changes. A later migration will be required if assigned cash-handover verification is implemented with a first-class assignment record.

## Recommended next implementation phase

Proceed to the next operational integration phase only after review of this boundary: define and implement first-class supervisory assignments (starting with cash handovers) and route every manager action through explicit property/resource/assignment policies. Keep disabled controls disabled until those records and policies exist.

## Pre-deployment verification

Run the full suite and build in CI, resolve repository-wide lint failures, and execute database-backed authorization tests against a non-production PostgreSQL database with owner, manager, POS-centre, verified employee, inactive, and cross-property fixtures. Do not deploy until those checks confirm that denied writes leave no partial records.
