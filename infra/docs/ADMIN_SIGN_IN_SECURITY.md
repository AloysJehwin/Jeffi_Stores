# Admin sign-in security

How admins sign in to a store's admin panel (`admin.<root>`, `admin-<slug>.<root>`, `admin.<store domain>`) and how each admin
picks their own factors. The platform controller (`controller.<root>`) has its own identity: `infra/docs/CONTROLLER_TEAM_ACCESS.md`.

## Layers

| Layer | What | Where it is checked |
| --- | --- | --- |
| 0. Certificate | Platform mTLS (Traefik client cert) on platform hosts; the store's own CA on `admin-<slug>`. The session's `authCertCN` must match the cert CN. | Edge + `middleware.ts`, `enforceCertGate` (`admin-identity.ts`) |
| 1. Identity | Email code, Google, or a **passkey** (username-less). | `/api/admin/auth/*` |
| 2. Second factor | The admin's **primary** factor, with their fallbacks: passkey, authenticator app (TOTP), text/WhatsApp code, email code, recovery code. | `lib/auth/admin-login.ts` |
| Step-up | A fresh passkey or authenticator code before sensitive changes. | `requireStepUp` (`account-security.ts`) |

A member may hold several live certificates, one per device (Laptop, Phone), and any of them passes layer 0. The owner
issues another or revokes one from Settings › Team (`/api/admin/users/[id]/certificates`, `lib/auth/admin-certificates.ts`);
issuing never touches the others. A revoke marks it in the store, the portal registry and, on a store, its CA registry,
then signs the member out, since a session does not record which certificate opened it. An owner keeps their last live one.

A user-verified passkey (PIN or biometric) is itself two factors, so a passkey sign-in completes on its own unless the
store policy turns that off ("Ask for a second factor after a passkey sign-in"). The second factor is never the same
method as the identity: after an email code (or Google, which proves the same mailbox) the email factor is not offered,
after a passkey the passkey isn't. A passkey without user verification that is an admin's only factor can't sign in on
its own: they sign in with the email code and use the passkey as the second factor.

## Factors

| Factor | Stored in | Notes |
| --- | --- | --- |
| Passkey | `admin_passkeys` | Several per admin, named, with created and last-used times. Platform authenticators and security keys. Relying party: the root (`jeffistores.in`) for `admin.<root>`; a store's own admin host is its own relying party (the controller has its own passkeys). Locally each `*.localhost` host is its own (browsers refuse `localhost` as the RP ID of a subdomain). The expected origin is the request's own admin host. |
| Authenticator app | `admins.mfa_secret_enc` (AES-GCM) | As before. |
| Text/WhatsApp code | `admins.mobile` (verified) | WhatsApp, else SMS, through messaging-service. Honours the store's Site Controls SMS/WhatsApp switches; with both off the method is unavailable. The admin turns it on in Account security. Changing or clearing the number (admin panel or certificate portal) switches it off again, so whoever can change the number can't reroute the factor. |
| Email code | the account email | A separate code namespace from the identity code. The admin turns it on. |
| Recovery codes | `admin_mfa_recovery_codes` (HMAC) | Ten, one-time, shown once. Fallback only. |

`admin_mfa_preferences.methods` is the admin's order: after the email code or Google, the first is asked (a passkey
starts by itself), the rest are fallbacks ("Try another way"). Without a row, the order is passkey, then authenticator
app. Only passkeys made for the host's relying party count, at sign-in and in Account security's order alike: a passkey
made on another address is listed as not usable there and left out of the order.

## Policy

`admin_auth_policy` (flagship DB, `platform-only/`): one platform-wide row (`surface = 'admin'`) that every store's admin
panel reads through the control-plane pool, cached 30 s per process. It is edited in the controller (Team & access ›
Sign-in policy, `team:write` behind a step-up, audited in `controller_audit_log`); a store's Account security only shows
it:

- **Allowed methods**: which second factors admins may use. At least one of passkey and authenticator app stays on.
- **Passkey required for roles** (e.g. store owners): those admins sign in with a passkey.
- **Minimum factors** (1 or 2): set-up second factors each admin must have. An admin who is short sets one up during
  sign-in, before the session is issued. Two factors keeps both passkey and authenticator allowed (they are what
  sign-in can enrol); so does a passkey that counts once (the authenticator).
- **Passkey counts as two factors** (default on; not shown since a passkey is only ever the second step).
- **Step-up groups**: team changes (`/api/admin/users` writes), payouts and wallet top-ups (`financial/payables/[id]/pay`, `financial/wallet/topup/create-order`,
  `financial/wallet/topup/upi/start`), bulk price changes
  (`inflation`, `inflation/rollback`). Changing one's own sign-in methods and an owner reset of another
  admin always need a step-up. The window is `step_up_minutes` (default 10). A sign-in with a passkey or authenticator
  code counts as a fresh step-up.

One policy for every store's admins. The controller has its own sign-in with a fixed floor (passkey or
authenticator every sign-in, a fresh step-up within 15 min for any write): `infra/docs/CONTROLLER_TEAM_ACCESS.md`.

A policy change that leaves an admin with nothing allowed asks them to prove a factor they already have, then set up
an allowed one, before the session is issued; it never lets a fresh enrolment stand in for an existing factor. Only an
admin with nothing set up (and no recovery codes) enrols straight after identity, as with TOTP before.

On a store DB the new tables haven't reached yet (mid-rollout), TOTP sign-in keeps working and step-ups aren't asked
(they can't be recorded); everything else needs the tables.

## Sign-in flow (admin panel)

1. `POST /api/admin/auth/email-otp/start` → `…/verify`, `POST /api/admin/auth/google`, or `POST /api/admin/auth/passkey`
   (`{}` → `{challengeId, options}`; `{challengeId, response}` → result). Each returns one of:
   - `{ mfa_required: true, ticket, methods, primary, hints: { phone, email } }`
   - `{ enroll_required: true, ticket, enroll: ['passkey' | 'totp', …] }`
   - `{ success: true, admin }` with the session cookie (a passkey that counts as both layers)
2. Second factor, with the 5-minute ticket:
   - `POST /api/admin/mfa/verify` `{ticket, code, method?}`: `totp`, `recovery_code`, `phone`, `email_otp`
     (without `method`, 6 digits are TOTP and anything else a recovery code, as before)
   - `POST /api/admin/mfa/challenge` `{ticket, method: 'phone' | 'email_otp'}` → `{ sent, channel, to, retryAfter }`
   - `POST /api/admin/mfa/passkey` `{ticket}` → `{challengeId, options}`; `{ticket, challengeId, response}` → result
3. Enrolment during sign-in (`enroll_required`):
   - `POST /api/admin/mfa/enroll-start` `{ticket}` → `{secret, qr_data_url, otpauth_url}`, then
     `POST /api/admin/mfa/enroll-confirm` `{ticket, secret, code}`
   - `POST /api/admin/mfa/enroll-passkey` `{ticket}` → options; `{ticket, challengeId, response, name}`
   - Either returns the session plus `recovery_codes` (shown once), or another `enroll_required` step.

Every session-issuing step goes through `finish()`: it enforces the policy minimum, burns the ticket (single use) and
writes the audit entry. The session's factors and surface go to `admin_session_auth` (kept off the session hot path).

## Account security (signed in)

Settings › Account security. Every change except renaming a passkey needs a step-up.

- `GET /api/admin/account/security` → factors, order, policy, this session's methods
- `PUT /api/admin/account/security` `{methods}` → the order and which of text/email codes are on
- `POST /api/admin/account/security/passkeys` `{}` → options; `{challengeId, response, name}` → saved
- `PATCH|DELETE /api/admin/account/security/passkeys/[id]`
- `POST /api/admin/account/security/totp` `{}` → secret + QR; `{secret, code}` → set up or replace; `DELETE` → remove
- `POST /api/admin/mfa/recovery-codes` → new codes (old ones stop working)
- `GET|POST /api/admin/account/security/step-up` → methods (+ passkey options) / `{method:'totp', code}` or
  `{method:'passkey', challengeId, response}`
- `GET|PUT /api/controller/team/sign-in-policy` (controller, `team:read` / `team:write`) → the platform policy

A route that needs a step-up answers `403 { error, step_up_required: true, methods }`. The admin shell's step-up guard
catches that response, asks for a passkey or authenticator code, and retries the request once.

Removing a factor (or switching one off) is refused when it would break the policy or leave no passkey or authenticator
app.

## Recovery

- **Recovery codes** at sign-in (`Lost your device? Use a recovery code`). Each use is audited.
- **Owner reset**: Team › Reset MFA (`PATCH /api/admin/users/[id]` `{reset_mfa: true}`) clears the admin's passkeys,
  authenticator, recovery codes and order, and revokes their sessions. Behind a step-up, audited. The admin sets up new
  factors at their next sign-in.

## Controller (`controller.<root>`)

The controller no longer uses this sign-in. It has its own identity (`controller_users`), passkeys, authenticator,
recovery codes, sessions (`controller_sid`, `controller_sessions`), onboarding and audit, with no link to `admins`:
see `infra/docs/CONTROLLER_TEAM_ACCESS.md`. Its passkeys use the controller host as relying party, so `relyingPartyFor`
returns null there and no admin passkey ceremony runs on that host. Its floor matches this page's strictest settings: a
passkey or authenticator code at every sign-in, and a fresh one (15 min) before any change.

## Rate limits, lockout and audit

- Route limits (`rate-limit.ts`): `/api/admin/mfa/*` 10/min, `/api/admin/auth/passkey` (and the controller's `/api/controller/auth/*`)
  20/min per IP; email-code resend cooldowns as before.
- Tickets and passkey challenges are single use (Redis `SET NX` / `GETDEL`).
- Codes: 5 tries each, 10-minute life. Eight wrong second factors in 15 minutes lock that admin's second step
  (and step-ups) for the rest of the window.
- `admin_audit_log` (entity `admin`, `metadata.kind = 'sign_in_security'`): every sign-in (with its factors), failed second
  factor, recovery-code use, enrolment, removal, order change, step-up, policy change and owner reset.

## Code

- `infra/shared/store-core/src/lib/auth/factors.ts`: the rules (pure, shared with the UI)
- `admin-factors.ts` (state, policy, codes, lockout, audit), `passkeys.ts` (WebAuthn via `@simplewebauthn/server`),
  `admin-login.ts` (sign-in steps), `account-security.ts` (signed-in changes, step-up, reset),
  `admin-session-auth.ts`
- Tables: `admin-service/database/tables/admin-mfa.sql`
- `package.json` overrides keep one copy of `@peculiar/asn1-schema` and `@peculiar/asn1-x509` (2.11.1). With two copies
  (mailauth's `@postalsys/vmc` pins 2.8.0) every ES256 sign-in fails with "Cannot get schema for 'ECDSASigValue'
  target", while registration still works. `tests/lib/auth/passkeys.test.ts` runs a software authenticator through
  register and sign-in and catches it. Run `npm install` after pulling this branch.

## Local testing

- Email code: `000000` works outside production (`ADMIN_DEV_OTP`).
- Passkeys work on `http://admin.localhost:<port>`, its own relying party locally.
  Chrome DevTools › WebAuthn, or Playwright's CDP virtual authenticator, stands in for a device.
