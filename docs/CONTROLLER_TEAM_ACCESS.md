# Controller identity, team and cloud access

How people get into the platform controller (`controller.<root>`), what each role can do, and how cloud access
(AWS, Azure, GitHub, Tailscale) is given and taken back. Track E of `docs/plans/CONTROLLER_PANEL_PLAN.md`.

## Own identity, apart from the store admin

The controller has no link to store admins, admin data or admin-service:

| | Store admin panel | Controller |
| --- | --- | --- |
| People | `admins` + `users` | `controller_users` |
| Passkeys | `admin_passkeys` (RP: the root, or the store's admin host) | `controller_passkeys` (RP: the controller host itself) |
| Authenticator | `admins.mfa_secret_enc` | `controller_users.totp_secret_enc` (same AES-GCM helper) |
| Recovery codes | `admin_mfa_recovery_codes` | `controller_recovery_codes` |
| Sessions | `auth_sessions` (`admin_sid`) | `controller_sessions` (`controller_sid`, host-only, `SameSite=Strict`) |
| Audit | `admin_audit_log` | `controller_audit_log` |
| Email codes | Redis `otp:*` | Redis `ctl:code:*` (a code from one never works on the other) |

All six tables are flagship-only: `controller-service/database/platform-only/tables/controller-identity.sql`.

Code: `packages/store-core/src/lib/controller-auth/` (`roles.ts` pure rules, `sessions.ts`, `users.ts`, `login.ts`
sign-in and onboarding, `gate.ts` scope and step-up checks, `tickets.ts` Redis state, `emails.ts`, `audit.ts`) and
`controller-service/src/lib/team-access/` (members, grants, connectors, profile). It lives in store-core because the
shared middleware gates the controller host.

### How existing controller pages keep working

Pages and `/api/admin/ecom/*` handlers written for the admin API still call `getAdminSession()` / `authenticateAdmin()`.
On the controller host those resolve the controller session instead (never an admin one) and present it as a platform
`administrator`, with the member and their real role under `controller`. The controller gate decides first (role scopes
in middleware and `principalGate`, step-ups in middleware), so the legacy view only lets through what the role allows.
`adminId` there is the controller member's id: writes recorded through `logAdminAudit` go to `controller_audit_log`
(audit context `controller:<id>`), never to `admin_audit_log`.

## Sign-in (`controller.<root>/login`)

1. Layer 0: the platform client certificate at the edge. In production a request without one is refused, and the
   session is bound to the certificate CN it signed in with.
2. Identity: an email code, or a username-less passkey.
3. Second factor every time: a passkey or authenticator code. A user-verified passkey counts as both. A recovery code is
   the fallback (audited, and it does not count as a step-up). Eight wrong factors in 15 minutes lock the second step
   and step-ups.
4. Session: 12 hours absolute, 60 minutes idle, device-bound like admin sessions. A suspended or removed member, or one
   past their access end date, is signed out on the next request (the session only resolves for an active member).

Step-ups: any change on the controller needs a passkey or authenticator confirmation within 15 minutes (middleware,
for `/api/admin/*` and `/api/controller/*`). `StepUpGuard` in the layout asks and retries.

API: `POST /api/controller/auth/{email-start,email-verify,passkey,verify,verify-passkey}`,
`GET|POST …/step-up`, `GET …/session` (passive), and the onboarding steps below.

## Onboarding

Invited members and bootstrap owners go through the same journey before they are active:

1. Verify the email with a code (from the invitation link `/login?invite=<token>` or by typing the address).
2. Name.
3. A passkey on this device (required).
4. An authenticator app as backup (optional, can be skipped).
5. Ten recovery codes, shown once; the member confirms they saved them.
6. Accept the controller terms (version recorded in the audit entry).

Only then is the member `active` and a session issued. A step left unfinished resumes at the next sign-in; once a
passkey exists, resuming needs that passkey. Steps can't be skipped or reordered (409).
`POST /api/controller/auth/onboarding{,-name,-passkey,-totp,-recovery,-terms}` with the onboarding ticket (Redis, 30 min).

**Bootstrap:** an address in `CONTROLLER_OWNER_EMAILS` (default `admin@jeffistores.in`) with no controller user gets one
on its first visit, as `administrator`, and onboards like everyone else. Bootstrap owners can't be removed, suspended or
demoted from the panel.

## Roles

| Role | Can |
| --- | --- |
| administrator | Everything, including approving cloud access |
| manager | Everything except approving cloud access; manages the roles below |
| developer | Infrastructure and instances (read), stores (read) |
| finance | Billing and pricing (read and write), stores (read) |
| support | Support tool (read and write), stores (read) |
| viewer | Read only (not the team or the audit) |

Every role also sees the overview and its own profile. The matrix is `ROLE_SCOPES` in `roles.ts`; pages map to areas in
`PAGE_AREAS`, APIs in `apiArea()`; unknown paths need `platform:*` (administrator and manager only). The sidebar hides
links outside the role (`ControllerLayout`); middleware shows `/no-access` for those pages and answers 403 for the APIs.

Hierarchy: higher roles manage lower ones (developer, finance and support are peers); an administrator may manage another
administrator who isn't a bootstrap owner; nobody changes their own membership.

## Team & access page (`/team`)

- **Members:** invite (email, role below your own, optional name and access end date), resend, change role, set the
  access end date, suspend, reactivate, offboard. Invitations last 7 days. Offboarding removes the member, ends every
  controller session and revokes every cloud grant in one action. Suspending ends their sessions.
- **Cloud access:** grants per member (`access_grants`): `requested → approved → active → revoking → revoked`, plus
  `failed` (retry approve or revoke). Only an administrator approves, behind the step-up. A grant whose connector isn't
  configured stays `requested` (approve answers 409). Expiry is optional (max 365 days).
- **Roles:** the matrix, read-only.
- **Connectors:** each connector's state (missing setting names only, never values) and the founder's setup steps.

API: `GET|POST /api/controller/team/members`, `PATCH|DELETE …/members/[id]`, `GET|POST …/grants`,
`PATCH …/grants/[id]` (`approve|reject|revoke`), `GET …/connectors`.

## Connectors

One interface (`connectors/types.ts`): `status()`, `grant(member, target)`, `revoke(member, target, ref)`, each with an
allowlist of targets and its own least-privilege credential. Live cloud calls happen only in production, or with
`TEAM_ACCESS_LIVE=1` set on purpose; tests mock the SDKs.

- **AWS** (`@aws-sdk/client-iam`): an IAM user per member under `/jeffi/team/`, tagged with the member id, created with
  the required permissions boundary, added to allowlisted groups only (anything named admin/root/owner/billing is
  dropped). The first console password goes straight to the member by email (SES, body not kept in the mail log) with a
  reset at first sign-in; it is never shown or stored. No access keys. Revoking the last group deletes the user (login
  profile, MFA devices, any keys). It refuses users outside the path or tagged for someone else.
  Settings: `TEAM_AWS_ACCESS_KEY_ID`, `TEAM_AWS_SECRET_ACCESS_KEY`, `TEAM_AWS_PERMISSIONS_BOUNDARY_ARN`,
  `TEAM_AWS_CONSOLE_URL`, optional `TEAM_AWS_GROUPS` (default `jeffi-developers,jeffi-readonly,jeffi-ops`).
- **Azure** (Graph B2B invite + allowlisted role assignments), **GitHub** (team membership through a GitHub App),
  **Tailscale** (invite with a tag): behind the same interface, reporting not configured. Their API calls land with their
  credentials (see each connector's setup steps on the page).

## Expiry and audit

- Daily cron `access_expiry` (`POST /api/cron/access-expiry`, k8s `cron-access-expiry`): revokes active grants past
  their expiry, and suspends members past their access end date (signing them out and revoking their grants).
- `controller_audit_log` (actor = controller member): sign-ins, failed factors, recovery-code use, step-ups, onboarding
  steps, profile changes, every member and grant change, and admin-API writes made on the controller host.

## My profile (`/profile`)

Name, passkeys (add, rename, remove; the last one can't go), authenticator app (set up, replace, remove), recovery codes
(new set), active controller sessions (sign one out, every other one, or everywhere). Every change needs the step-up.
API under `/api/controller/profile/*`.

## Founder steps

- After merging: `npm install` (adds `@aws-sdk/client-iam`).
- The schema reaches production through `release-db.sh` (new tables only, no migration).
- Members reach the controller host through the platform mTLS edge, so a new member also needs a platform client
  certificate; issuing those is still tied to the admin certificate portal (open decision).
- Connector credentials (AWS user/role with the path-scoped policy and boundary; Entra app with `User.Invite.All` and an
  ABAC-conditioned User Access Administrator; GitHub App members permission; Tailscale API key), as listed on the
  Connectors tab.
