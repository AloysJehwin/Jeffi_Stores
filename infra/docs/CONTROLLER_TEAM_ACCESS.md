# Controller identity, team and cloud access

How people get into the platform controller (`controller.<root>`), what each role can do, and how cloud access
(AWS, Azure, GitHub, Tailscale) is given and taken back. Track E of `infra/docs/plans/CONTROLLER_PANEL_PLAN.md`.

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

Code: `infra/shared/store-core/src/lib/controller-auth/` (`roles.ts` pure rules, `sessions.ts`, `users.ts`, `login.ts`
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
| developer | Infrastructure and instances (read), stores (read), dev credentials (read and write) |
| finance | Billing and pricing (read and write), stores (read) |
| support | Support tool (read and write), stores (read) |
| viewer | Read only (not the team, the audit or dev credentials) |

That table is the built-in preset (`ROLE_SCOPES` in `roles.ts`). Every member also sees their own profile. Pages map to
areas in `PAGE_AREAS`, APIs in `apiArea()`; unknown paths need `platform:*` (administrator and manager by default).

**Editing roles:** an administrator can change any role's preset, administrator included, on the Roles tab. The edited
set lives in `controller_role_scopes` (no row = built-in; saving the built-in set deletes the row). Sessions and member
rows join it and carry it as `preset`, so middleware, `requireController`, page gates, the sidebar and search all use it
on the member's next request. Members with custom scopes keep theirs. Guards: only administrators edit (`canEditRoles`),
the administrator role always keeps Team & access read and write (`LOCKED_ROLE_SCOPES`), and demoting, suspending or
removing the last active administrator is refused (409). Each change is audited as `role_updated` / `role_reset`
(entity `controller_role`, with before, after, added and removed). The sidebar hides
links outside the role (`ControllerLayout`); middleware shows `/no-access` for those pages and answers 403 for the APIs.

Hierarchy: higher roles manage lower ones (developer, finance and support are peers); an administrator may manage another
administrator who isn't a bootstrap owner; nobody changes their own membership.

## Team & access page (`/team`)

- **Members:** invite (email, role below your own, optional name and access end date), resend, change role, set the
  access end date, suspend, reactivate, offboard. Invitations last 7 days. Offboarding removes the member, ends every
  controller session and revokes every cloud grant in one action. Suspending ends their sessions.
- **Access:** what each member's role gives them in GitHub, Azure and AWS, what they hold, and what the provisioning
  loop would do (see Role-driven access below), plus their controller certificate. Per system (and for certificate
  rotation) an Off / Dry run / Live switch (administrators), per member Reconcile now, certificate Re-issue / Revoke and
  the activity link, per failed grant Retry, and the role → access matrix.
- **Activity:** members' GitHub, Azure and AWS activity, filtered by system, member and dates (see Activity below).
- **Cloud access:** one-off grants per member (`access_grants`, `origin = 'manual'`): `requested → approved → active →
  revoking → revoked`, plus `failed` (retry approve or revoke). Only an administrator approves, behind the step-up. A
  grant whose connector isn't configured stays `requested` (approve answers 409). Expiry is optional (max 365 days).
  Role grants show here too.
- **Roles:** the matrix. Administrators edit a role in place: the pencil at the top of its column turns its cells into
  None / Read / Write switches (approve: No / Yes); save, use the built-in set, or cancel from the same corner. Read-only
  for everyone else.
- **Connectors:** each connector's state (missing setting names only, never values) and the founder's setup steps.

API: `GET|POST /api/controller/team/members`, `PATCH|DELETE …/members/[id]`, `GET|POST …/grants`,
`GET …/access`, `POST …/access/reconcile` (`{ userId? }`), `POST …/access/grants/[id]/retry`, `PATCH …/access/settings`
(`{ system, mode }`, administrators), `GET …/activity` (`?system=&userId=&from=&to=&cursor=`),
`PATCH …/grants/[id]` (`approve|reject|revoke`), `GET …/connectors`, `GET …/roles`, `PATCH …/roles/[role]`
(`{ scopes: [...] | null }`, administrators only).

## Connectors

One interface (`connectors/types.ts`): `status()`, `grant(member, target)`, `revoke(member, target, ref)`, each with an
allowlist of targets and its own least-privilege credential. Live cloud calls happen only in production, or with
`TEAM_ACCESS_LIVE=1` set on purpose; tests mock the SDKs.

- **AWS** (`@aws-sdk/client-iam`): an IAM user per member under `/jeffi/team/`, tagged with the member id, created with
  the required permissions boundary `jeffi-team-boundary`, added to allowlisted groups only (anything named
  admin/root/owner/billing is dropped). The first console password goes straight to the member by email (SES, body not
  kept in the mail log) with a reset at first sign-in; it is never shown or stored. No access keys. Revoking the last
  group deletes the user (login profile, MFA devices, any keys). It refuses users outside the path or tagged for someone
  else. Credential: role `jeffi-team-access`, assumed with the controller pod's web identity token (oidc.jeffistores.in,
  service account `jeffi-stores-controller-service`); static keys still work. `infra/deploy/aws/team-access/apply.sh` makes
  the boundary, the group policies (`jeffi-developers`, `jeffi-readonly` = ViewOnlyAccess, `jeffi-ops` = view + logs +
  reboot store instances, each + self-service password/MFA) and the role.
  Settings: `TEAM_AWS_ROLE_ARN` (or `TEAM_AWS_ACCESS_KEY_ID` + `TEAM_AWS_SECRET_ACCESS_KEY`),
  `TEAM_AWS_PERMISSIONS_BOUNDARY_ARN`, `TEAM_AWS_CONSOLE_URL`, optional `TEAM_AWS_GROUPS`.
- **Azure** (plain REST): a Microsoft Graph guest invitation, then an allowlisted built-in role (Reader, Key Vault
  Secrets User/Reader, Monitoring Reader) at an allowlisted scope (resource group, `rg/vault` or a full id in the
  subscription), with a deterministic assignment name. Revoking deletes the assignment; the guest account stays. App
  `jeffi-team-access` (Graph `User.Invite.All`), signing in with the controller pod's federated token (no secret) or
  `TEAM_AZURE_CLIENT_SECRET`; Role Based Access Control Administrator conditioned to the allowlisted roles for users.
  `infra/deploy/azure/team-access.sh` sets it up. Settings: `TEAM_AZURE_TENANT_ID`, `TEAM_AZURE_CLIENT_ID`,
  `TEAM_AZURE_SUBSCRIPTION_ID`, optional `TEAM_AZURE_ROLES` (default `Reader@jeffi-prod-cin`).
- **GitHub** (GitHub App, `jose` JWT): team membership in the organisation by the member's GitHub username (My
  profile, `controller_users.github_login`); GitHub invites them to the org when needed. Revoking removes the team
  membership, and the org membership when the grant brought them in and no allowlisted team is left; org admins are
  never touched. Settings: `TEAM_GITHUB_APP_ID`, `TEAM_GITHUB_PRIVATE_KEY`, `TEAM_GITHUB_ORG`, optional
  `TEAM_GITHUB_TEAMS` (default `contributors,developers`; maintainer/admin-like slugs dropped). Jeffi-ERP teams nest
  `contributors` (triage, 14 repos) > `developers` (write, all but .github) > `maintainers` (maintain + the Merge gate
  bypass; founder-managed). Org owners alone hold admin.
- **Tailscale**: a tailnet invitation with the member role (reuses an open invite; leaves existing members alone);
  revoking cancels the invite or deletes the member, never a higher role. Tailscale accepts invites only from a
  user-owned API access token (full admin, at most 90 days), so the tailnet policy must keep `autogroup:member` to
  `tag:dev`. Settings: `TEAM_TAILSCALE_API_KEY`, `TEAM_TAILSCALE_TAILNET`, `TEAM_TAILSCALE_API_KEY_EXPIRES`
  (YYYY-MM-DD; past it the connector reports not configured), optional `TEAM_TAILSCALE_TAGS`.

Where the settings live: `infra/scripts/team-access-secret.sh` writes them to `jeffi/production` (Secrets Manager) and
`jeffi-production` (Key Vault), and locally to `.env.local.overrides` + `.env.local` on the founder's machine. Never
`jeffi/local` (the `jeffi-developers` group reads it); `store-secret-exclude.txt` keeps `TEAM_*` out of the store secret.
A connector can be configured locally yet act only from the pod (its note says so); live calls are off locally anyway.

## Slack

The team's own workspace, connected once on the Slack tab (`/team?tab=slack`, `lib/slack`, table `team_slack_connection`, one row).

- **Connect:** the tab opens Slack's "create an app" page with the name and the four permissions filled in (`chat:write`, `chat:write.public`, `channels:read`, `groups:read`). Install it, paste the bot token (`xoxb-…`). It is stored encrypted and never returned. `team:write`.
- **Send to Slack:** the Slack button in the top bar is on every page, and beside the buttons of a workflow's execution and run. It sends the page's title, a note, a link back and, unless switched off, what the page shows: figures, fields, tables (20 rows each) and error notes, read from the page itself (`components/slack/page-details.ts`), so nothing goes along that the member does not see. Needs `collab:write`. Forms, dialogs and anything under `data-share-skip` stay out; Dev credentials, Platform apps and Providers send only their link; anything that looks like a credential is blanked on the server.
- A new tile or list shows up there by itself when it uses the kit (`Kpi`, `MiniStat`, `CompactStat`, `Field`, `Table`); a tile of its own needs `data-fact="<label>"` and `data-fact-value`.
- Connecting, disconnecting, changing the channel and every message sent are in the audit log.

## Role-driven access (provisioning)

Design: `infra/docs/plans/TEAM_ACCESS_PROVISIONING_PLAN.md`. Code: `controller-service/src/lib/team-access/provisioning/`.

- **Matrix** (`matrix.ts`, `ROLE_ACCESS`): per role, the GitHub teams (+ the root repo as a collaborator for
  developer and up), Azure `Role@scope` targets and AWS groups. A target must also be on that connector's allowlist
  (`TEAM_GITHUB_TEAMS`, `TEAM_AZURE_ROLES`, `TEAM_AWS_GROUPS`), so the matrix can never grant beyond it. Admin-level
  roles, Key Vault secrets and the maintainers team are never in it.
- **Loop** (`reconcile.ts`): desired = the matrix for an active member who isn't a bootstrap owner, nothing otherwise
  (owners are never touched); actual = their role grants (`access_grants.origin = 'role'`). Grants go before revokes
  in a system (a role change never drops the org membership on the way). A member who isn't active loses every grant,
  manual ones too. A changed GitHub username re-gives the GitHub grants to the new one. Runs after a role change,
  reactivation, a finished onboarding and a GitHub username change (in the background), and every 15 minutes
  (`team_access_reconcile`, `POST /api/cron/team-access-reconcile`). Suspension and offboarding revoke every grant
  at once.
- **Modes** (`team_access_settings`, no row = dry run): off (left alone), dry run (the plan is shown and, outside the
  cron, audited as `access_planned`; nothing changes), live (applied). Live needs the connector configured and an
  administrator behind the step-up; live calls still need production or `TEAM_ACCESS_LIVE=1`.
- **Retries:** a failed role grant (`attempts`, `next_attempt_at`) is retried after 5 min, 15 min, 1 h, 4 h and 12 h,
  then waits for Retry on the Access tab.
- **GitHub root repo:** target `repo:<TEAM_GITHUB_ROOT_REPO>` on the GitHub connector, through a second app
  (`TEAM_GITHUB_REPO_APP_ID`, `TEAM_GITHUB_REPO_PRIVATE_KEY`) installed on that repo only with Administration: write.
  On a personal-account repo every collaborator gets write. It never removes a collaborator it didn't add, nor the
  owner.

## Dev credentials

Local development secrets are brokered by the controller: `infra/scripts/team-env.mjs` signs a terminal in and starts
commands with the credentials in memory only. Role `devcreds` scope, page `/team/dev-credentials`, off until
`TEAM_DEV_CREDENTIALS=on`. See [TEAM_DEV_CREDENTIALS.md](TEAM_DEV_CREDENTIALS.md).

## Controller certificates

Each member has a client certificate for controller.<root> (`controller_certificates`, OU=Controller, 365 days),
issued on invite, resend and reactivation, delivered once through the certificate portal and checked at sign-in
(`controllerCertGate`; the edge is Traefik `platform-mtls`, like admin.<root>). Suspension, removal and the access-end
sweep revoke it; Re-issue and Revoke are on the Members and Access tabs.

Rotation (`provisioning/certificates.ts`, daily in `access_expiry`, Certificates mode on the Access tab, dry run by
default): an active member whose certificate ends within 30 days gets a new one while the old keeps working; the first
sign-in with the new one revokes the older ones (`revoke_reason = 'rotated'`). An active member whose certificate
expired, or who has none, gets one. A certificate revoked by hand is left alone, and bootstrap owners are never
touched. Each issue is audited (`member_certificate_rotated` / `member_certificate_issued`).

## Activity

`controller-service/src/lib/team-access/activity/`, cached in `team_activity_events` (180 days) by the
`team_activity` cron every 30 minutes (`POST /api/cron/team-activity`), with a cursor per source
(`team_activity_cursors`). Only events by members are stored.

- **GitHub:** repository events (`/repos/{repo}/events`) of the Jeffi-ERP repos and the root repo, matched by
  username. The org audit-log API needs Enterprise Cloud; Jeffi-ERP is on the free plan.
- **Azure:** the Activity Log per allowlisted resource group, matched by the guest's object id. Writes and actions
  only; portal sign-ins need Entra ID P1.
- **AWS:** CloudTrail event history (`LookupEvents` by IAM user name) in `TEAM_AWS_ACTIVITY_REGIONS` (default
  `us-east-1`): management events including reads and console sign-ins, 90 days.

The controller's credentials need read access for this: `cloudtrail:LookupEvents` on the `jeffi-team-access` role
(`infra/deploy/aws/team-access/role-policy.json`) and Monitoring Reader for the `jeffi-team-access` app at each resource group
(`infra/deploy/azure/team-access.sh`).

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
- The schema reaches production through `release-db.sh` (new tables only, no migration). `controller_role_scopes`
  must exist before the new controller code runs: controller sessions join it, and without it nobody can sign in. The
  release pipeline applies the schema before the rollout, so only a hand-run release needs care.
- Members reach the controller host through the platform mTLS edge, so a new member also needs a platform client
  certificate; issuing those is still tied to the admin certificate portal (open decision).
- Connector setup: the scripts above (AWS, Azure), the GitHub App and Tailscale API key (console steps), then the
  settings through `infra/scripts/team-access-secret.sh`, as listed on the Connectors tab.
- Role-driven access starts in dry run for every system. Review the plan on the Access tab, then switch a system to
  Live. Before that: rerun `infra/deploy/aws/team-access/apply.sh --apply` (CloudTrail read) and
  `TEAM_AZURE_ROLES='Reader@jeffi-prod-cin,Monitoring Reader@jeffi-prod-cin' bash infra/deploy/azure/team-access.sh --apply`
  (Monitoring Reader assignable, Activity Log read), set the same `TEAM_AZURE_ROLES` in the controller secrets, and
  create the root-repo app (Connectors tab steps).
