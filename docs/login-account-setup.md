# Initial passwords and owner-managed logins

Open the relevant portal's login page and choose **Set / change login password**. Enter the login ID and temporary password, then choose a new password. The temporary password never grants portal access. Password setup does not sign the user in; return to the login page and use the new password.

The new password requires at least 12 characters, including uppercase, lowercase, a number and a symbol. At most 72 UTF-8 bytes are accepted to avoid bcrypt truncation. Account passwords are independent of employee four-digit transaction PINs.

## Registering managers and configuring stations

After the owner has changed their initial password and signed in, open **Owner → Staff → Manager, POS & Kitchen Logins**.

- Register a manager by entering their name and email. The application generates a unique name-based Staff ID, manager account and temporary password. Share the displayed login details privately. This does not create owner privileges.
- Configure Reception (`RCP-01`), Indoor Bar (`IBR-01`), Lounge (`LNG-01`) or Kitchen (`KIT-01`) by entering the management-controlled recovery email and generating temporary login details.
- The owner may reissue a manager or station temporary password. Reissuing invalidates the previous password, existing sessions and outstanding recovery links, and requires another password change.
- **Remove Manager Login** disables that manager, clears their password hash, increments the session version and revokes outstanding recovery links. Their email cannot sign in or recover that account, and credential reissue cannot reactivate it. The historical account and activity remain available for audit records.
- Temporary passwords are shown only in the successful issuance response. They are not saved in browser storage or audit logs; only the bcrypt hash is retained in the account.

## Forgotten passwords

**Forgot password?** is available on all four login pages before sign-in. Configured email recovery uses a 15-minute, single-use link. Manager/owner links go to their registered email. Station links go to the owner-configured recovery email, falling back to the property's active owner email. Unknown accounts receive the same accepted message as known accounts. Requests are serialized and limited to one per minute and three per hour per account.

Gmail delivery still requires `SMTP_USER`, `SMTP_APP_PASSWORD`, `APP_BASE_URL` and `EMAIL_DELIVERY_ENABLED=true`. Without those settings the app clearly reports email recovery unavailable. Choosing a new password with a known temporary/current password, and owner-issued replacement credentials, work without email.

## Deployment and verification

Migration `20261202220000_account_password_setup` adds required-change/version fields, a station recovery email and dedicated password-reset tokens. Token digests alone are stored. Changes atomically consume recovery links, clear account lockout and invalidate existing sessions through the password version. Google login cannot bypass first-use setup. Environment-based owner-password fallback is no longer accepted.

`scripts/bootstrap-login-passwords.mjs --property-id ajaleye-main` previews one-time issuance for the existing owner and four stations. Add `--execute` only to perform the explicitly requested issuance. Random initial credentials go solely into an ignored private `.tmp` file, with a confirmation marker after the transaction succeeds. An audit marker prevents accidental repeat issuance. Staff PINs are unchanged. Manager registration remains owner-controlled; the script creates no manager identity.

Verification: 61 test files / 341 tests passed, with 21 guarded PostgreSQL tests skipped in this invocation. The optimized production build generated all 105 pages. Lint has zero errors and 67 existing warnings. `scripts/demo-login-setup-e2e.mjs` passed the initial 16 checks against both development and production local builds and all 20 final production-build checks after adding manager removal. Coverage includes manager creation, pre-login password changes, POS initial credentials, owner-only boundaries, session invalidation, recovery-link token removal/replay rejection, removed-manager sign-in rejection and prevention of reactivation through credential reissue. No live Gmail message was sent.

Browser QA also exposed and fixed public-origin validation behind Next's internal URL and PostgreSQL advisory-lock result decoding in account/staff registration and staff PIN reset requests. Reset forms preserve private tokens across React Strict Mode effect replay while removing them from the address bar.
