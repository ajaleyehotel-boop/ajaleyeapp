# Deployment preparation — 2 December 2026

The security upgrade was prepared in `.tmp/next-security-deploy-20261202` on branch `codex/security-deploy-20261202`. The selected target was Next.js 16.5.0, with matching `eslint-config-next`. Verified dependency and configuration changes were copied into the main checkout for release.

Verification on the updated build: 56 test files / 310 tests passed; 5 guarded database files were skipped in this command and had previously passed separately (21 tests). The production build generated all 99 pages. All 71 authenticated route/viewport smoke checks passed with zero browser errors, redirects or overflow failures. ESLint completed with zero errors and 67 existing warnings. Earlier transaction and PIN-reset E2E checks passed 17/17 and 8/8 respectively.

The build script now runs `prisma generate` before `next build`, preventing a cached Prisma client from missing newly added schema fields. `.vercelignore` excludes environment files, local credentials, test databases and QA artifacts.

The configured hosted hotel database was checked read-only, then its two pending migrations were applied successfully:

- `20261202200000_independent_kitchen_station`
- `20261202210000_no_shift_pos_production`

The existing Reception, Indoor Bar and Lounge POS accounts and passwords were preserved. The missing `KIT-01` station was provisioned with a randomly generated password stored only under the ignored `.tmp` directory. No fictional demo records were added to the hosted database. No manager account existed during the readiness check; management must register the intended manager using the owner portal.

The hotel account was authenticated and the existing `ajaleye/ajaleyeapp` project was linked successfully. A separate CLI authentication directory is used under `.tmp/vercel-hotel-auth`. The user explicitly approved copying the four existing database/authentication settings into this project's previously empty production environment; secret values were supplied through stdin and were not printed.

Production secrets must be verified in that Vercel project before publishing: `DATABASE_URL`, the existing stable `AUTH_SECRET` (also used as the PIN pepper unless a separate pepper was already configured), and `STAFF_DEVELOPMENT_PREVIEW=0`. Do not rotate the PIN pepper during this deployment. Gmail recovery requires `SMTP_USER`, `SMTP_APP_PASSWORD`, `APP_BASE_URL` and `EMAIL_DELIVERY_ENABLED=true`; those values are not available in the local environment, so live inbox delivery is still unverified.

The Next.js upgrade is not a complete dependency audit remediation. The production dependency audit still reports eight high findings through existing Nodemailer/Auth.js, Zod, and Prisma CLI dependency chains. No blanket `npm audit fix --force` or Prisma/Auth.js major migration was performed. These findings need separate compatibility review; the current PIN mailer uses fixed templates and server-controlled transport settings, and delivery is disabled without explicit mail configuration.
