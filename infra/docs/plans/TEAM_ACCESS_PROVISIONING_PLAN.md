# Team access provisioning and activity (controller)

Status: **approved by the founder 2026-12-02.** Built in dry run: the reconcile loop, the Access and Activity tabs, the
root-repo target, the certificate rotation and the nav groups. Real grants wait for the credentials and the founder
switching each system to Live. Builds on Track E (`infra/docs/CONTROLLER_TEAM_ACCESS.md`).

## Goal

A controller member's role decides their GitHub, Azure and AWS access. The controller gives it when they become
active, changes it when their role changes, and takes it all back when they are suspended, removed or expire. Each
member's activity in those systems is visible on the Team & access page.

## What exists today (checked 2026-12-02, read-only)

- `access_grants` + connectors (`controller-service/src/lib/team-access/`): one grant per member × target, given only
  when an administrator approves it. Live calls only in production or with `TEAM_ACCESS_LIVE=1`.
- **GitHub:** app `jeffi-team-access` (id 5980981) installed on **Jeffi-ERP** with only Members: write. Teams
  `contributors` (triage) > `developers` (write) > `maintainers` (founder-managed). Jeffi-ERP is on the **free** plan.
- **Root repo** `AloysJehwin/Jeffi_Stores`: **personal-account** repo, **public**. Collaborators today: the founder
  (admin) and one manual write collaborator. `main` needs a PR and 3 checks, with **0 required approvals**.
  Production deploys wait on the `production` environment's reviewers.
- **Azure:** app `jeffi-team-access` exists, with Role Based Access Control Administrator (conditioned) on
  `jeffi-prod-cin`.
- **AWS (708835965056):** role `jeffi-team-access`, boundary `jeffi-team-boundary`, groups `jeffi-developers`,
  `jeffi-readonly`, `jeffi-ops` exist; no `/jeffi/team/` users yet; no Identity Center; no CloudTrail trail (event
  history still works).

## Role → grant matrix (proposed)

| Controller role | GitHub org (Jeffi-ERP) | GitHub team | Root repo `Jeffi_Stores` | Azure (scope `jeffi-prod-cin`) | AWS group(s) |
| --- | --- | --- | --- | --- | --- |
| administrator | member | `developers` (write) | collaborator (write) | Reader, Monitoring Reader | `jeffi-ops` |
| manager | member | `developers` | collaborator (write) | Reader | `jeffi-readonly` |
| developer | member | `developers` | collaborator (write) | Reader, Monitoring Reader | `jeffi-developers`, `jeffi-readonly` |
| finance | member | `contributors` (triage) | none (public read) | none | none |
| support | member | `contributors` | none | none | none |
| viewer | member | `contributors` | none | none | none |

- GitHub org role is always **member**, never owner. `maintainers` stays founder-managed and is never automatic.
- A personal repo gives collaborators **write** only (GitHub has no read/triage there), so only developer and up get
  it. Everyone can already read it (public).
- Never automatic: Key Vault Secrets User, any Owner/Contributor/User Access Administrator, AWS AdministratorAccess,
  `maintainers`. Those stay as one-off grants through the existing approve flow (Cloud access) or by hand.
- The matrix lives in code (`team-access/provisioning/matrix.ts`) and every target must also be on that connector's
  allowlist (`TEAM_GITHUB_TEAMS`, `TEAM_AZURE_ROLES`, `TEAM_AWS_GROUPS`), so a matrix typo can't grant anything new.
  Editing it on the Roles tab (a table, like `controller_role_scopes`) is a later step.
- Tailscale stays manual (not in the matrix).

## How each grant is made

- **GitHub org + team:** existing connector. `PUT /orgs/{org}/teams/{team}/memberships/{login}` (GitHub invites to the
  org when needed). Needs the member's GitHub username (My profile). Org admins are never touched.
- **GitHub root repo (new target `repo:AloysJehwin/Jeffi_Stores` on the GitHub connector):**
  `PUT /repos/{owner}/{repo}/collaborators/{login}` (an invitation the member accepts); revoke deletes the pending
  invitation or the collaborator. It only removes collaborators it added (stored on the grant); the repo owner and
  existing collaborators are never touched. Credential: a **second GitHub App** `jeffi-repo-access`, owned by
  AloysJehwin, installed on Jeffi_Stores only, with Administration: write + Metadata: read. Administration: write is
  strong (it could also change settings), so it is a separate app with its own key, and the code calls only the
  collaborator endpoints.
  - Alternative (not proposed now): move Jeffi_Stores into an organisation. Then repo access is a team permission
    (read/triage/write per role) and no Administration permission is needed, but CI OIDC subjects, apps and
    environments move with it. A bigger change for later.
  - Risk to decide: with 0 required approvals, a write collaborator can merge a green PR into `main`; production
    still waits on the `production` environment reviewers. Requiring 1 approval (CODEOWNERS) would close that, but
    `enforce_admins` is on, so the founder's own PRs would then need an approval too.
- **Azure:** existing connector. Graph `POST /v1.0/invitations` (Entra guest; Microsoft emails them), then ARM
  `PUT …/roleAssignments/{deterministic name}` for each matrix role at the resource group. Revoke deletes the
  assignment; the guest account stays (removing guests is by hand). Never subscription scope, never Owner.
- **AWS:** existing connector, keeping the founder's 2026-11-29 decision (IAM users under `/jeffi/team/`, permissions
  boundary, allowlisted groups, password emailed by SES, no access keys, **no Identity Center**). A user with no group
  left is deleted. The console access is limited to what the groups' policies allow, inside the boundary.

## The reconcile loop

`reconcileMember(userId, trigger)` and `reconcileAll(trigger)`, per system:

1. **Desired** = matrix[role] for an **active** member who isn't a bootstrap owner; otherwise nothing. Invited and
   onboarding members get nothing until they finish onboarding (an invite could be mistyped).
2. **Actual** = the member's open role grants (`origin = 'role'`) in `access_grants`.
3. **Plan** = grants to add (desired, not open) and grants to revoke (open, not desired). Within a system, grants go
   before revokes, so a role change from developer to viewer adds `contributors` before leaving `developers` (no
   org re-invite) and AWS adds `jeffi-readonly` before leaving `jeffi-developers` (the user isn't deleted).
4. **Mode per system** (`team_access_settings`): `off` (nothing), `dry_run` (the plan is shown and audited, no grant
   rows, no calls), `live` (the plan runs through the connectors). New systems start in `dry_run`. Only an
   administrator switches a system to `live`, behind the step-up; live calls still need production or
   `TEAM_ACCESS_LIVE=1`.
5. Bootstrap owners (`CONTROLLER_OWNER_EMAILS`) are skipped entirely: the automation never touches the founder.

Manual grants (`origin = 'manual'`, the existing approve flow) are left alone by the loop, except that suspension,
removal and expiry revoke them as today.

**Triggers:** onboarding finished (status becomes active), role change, reactivation, suspend, remove, access-expiry,
GitHub username change on My profile, and a 15-minute cron (`cron-team-access-reconcile`). Lifecycle triggers run
after the action returns (fire and forget, logged), so a slow cloud API never blocks the panel; the cron catches
anything missed. One run per member at a time (Postgres advisory lock); the unique open-grant index stops duplicates.

**Suspend now revokes everything** (today it only ends sessions and certificates). Reactivation re-grants the role
grants: GitHub re-invites, AWS makes a new user and emails a new password, Azure re-adds the role.

## States, retries, revocation

Each grant row keeps its state; the panel rolls them up per member × system:

| Panel state | From grant rows |
| --- | --- |
| would grant / would revoke | dry run: the plan, no rows |
| pending | requested, approved, revoking |
| granted | active |
| failed (with the error) | failed; the connector's message, trimmed, never a secret |
| revoked | every grant revoked, nothing desired |
| not in role | nothing desired, nothing held |

- **Retries:** a failed role grant is retried by the cron with backoff (5 min, 15 min, 1 h, 4 h, 12 h). After 5
  attempts it stays failed until someone presses **Retry** (resets the count). New columns on `access_grants`:
  `origin`, `attempts`, `last_attempt_at`, `next_attempt_at`.
- **Revocation** goes through the same connector code as today (`revokeOne`): GitHub team, then org membership if the
  grant brought them in and no allowlisted team is left; repo collaborator or pending invitation; Azure role
  assignment; AWS group, then the user when no group is left. A failed revoke stays `failed` with the error and is
  retried like a grant. Every step is in `controller_audit_log`.

## Credentials (and where they live)

| What | Exists? | Needed for |
| --- | --- | --- |
| `TEAM_GITHUB_APP_ID`, `TEAM_GITHUB_PRIVATE_KEY`, `TEAM_GITHUB_ORG` (app `jeffi-team-access`) | app yes; settings: see Connectors tab | org + teams; GitHub activity of org repos |
| `TEAM_GITHUB_REPO_APP_ID`, `TEAM_GITHUB_REPO_PRIVATE_KEY`, `TEAM_GITHUB_ROOT_REPO` (app `jeffi-repo-access`) | **new; the founder creates the app and key** | root repo collaborators + its activity |
| `TEAM_AZURE_*` (app `jeffi-team-access`, federated, no secret) | yes | guests + role assignments |
| Azure: `Monitoring Reader` for the `jeffi-team-access` service principal on `jeffi-prod-cin` | **new role assignment** | reading the Activity Log |
| Azure: `TEAM_AZURE_ROLES=Reader@jeffi-prod-cin,Monitoring Reader@jeffi-prod-cin` + `infra/deploy/azure/team-access.sh --apply` | **update** | lets the RBAC-admin condition assign Monitoring Reader |
| `TEAM_AWS_*` (role `jeffi-team-access`, web identity) | yes | IAM users + groups |
| AWS: `cloudtrail:LookupEvents` added to `infra/deploy/aws/team-access/role-policy.json` + `apply.sh --apply` | **update** | reading CloudTrail event history |

All settings go to `jeffi/production` (Secrets Manager) **and** `jeffi-production` (Key Vault) through
`infra/scripts/team-access-secret.sh`, never `jeffi/local`; `store-secret-exclude.txt` already keeps `TEAM_*` out of the
store bundle. Values are never printed.

## Activity

Cached in `team_activity_events`, refreshed by a 30-minute cron (`cron-team-activity`) from a cursor per source (with
a 10-minute overlap, deduplicated by the system's own event id), kept 180 days. Only events by people we manage are
stored, mapped to the member.

- **GitHub:** the org audit-log API needs Enterprise Cloud, and Jeffi-ERP is on the free plan. What works: the
  repository events API (`GET /repos/{owner}/{repo}/events`: pushes, PRs, reviews, issues, comments, branches,
  releases; the last 90 days and 300 events per repo) for the root repo and the Jeffi-ERP repos, matched to members
  by `actor.login`. Not the user-wide events feed (that is their activity anywhere on GitHub). Org membership changes
  come from our own audit log. Real-time webhooks are a later step: the controller host needs a client certificate,
  so GitHub can't reach it there.
- **Azure:** the Activity Log (`…/providers/Microsoft.Insights/eventtypes/management/values`, `resourceGroupName eq`
  per granted resource group, 90 days). Its filter can't select a caller, so events are matched to the member by the
  guest's object id (`claims.oid`) from the grant. It records writes and actions only, not reads; portal sign-ins
  need Entra ID P1 (the Graph sign-in log), which this tenant doesn't have, so they aren't shown.
- **AWS:** CloudTrail `LookupEvents` with `Username = <their IAM user>` in each region of `TEAM_AWS_ACTIVITY_REGIONS`
  (default `us-east-1`): management events including reads and `ConsoleLogin`, 90 days, free, 2 calls a second per
  region. No data events (that needs a paid trail).

**UI:** a per-member Access panel (each system's state, desired targets, last error, Retry, Reconcile now) and an
Activity tab for the team and per member, filtered by system, member and date range, as an infinite list.

## Schema (new tables, no migration)

The new tables reference `controller_users`, which lives in `controller-service/database/platform-only/`, so they sit
next to `access_grants` there (flagship only).

- `access_grants`: + `origin text NOT NULL DEFAULT 'manual'` (`manual|role`), `attempts int NOT NULL DEFAULT 0`,
  `last_attempt_at`, `next_attempt_at`.
- `team_access_settings (system pk, mode off|dry_run|live, updated_by → controller_users, updated_at)`.
- `team_activity_events (id, user_id → controller_users, system, external_id, occurred_at, actor, action, target,
  summary, source_ip, details jsonb, fetched_at)`, unique `(system, external_id)`, indexes on `(user_id, occurred_at
  DESC)` and `(system, occurred_at DESC)`.
- `team_activity_cursors (system, source) pk, last_event_at, last_run_at, last_error`.

## API

- `GET /api/controller/team/access`: modes and every member's per-system state and plan (team:read).
- `POST /api/controller/team/access/reconcile` `{ userId? }`: one member or everyone, now (team:write, step-up).
- `POST /api/controller/team/access/grants/[id]/retry` (team:write, step-up).
- `PATCH /api/controller/team/access/settings` `{ system, mode }` (access:approve, step-up).
- `GET /api/controller/team/activity?system=&userId=&from=&to=&cursor=` (team:read).
- `POST /api/cron/team-access-reconcile`, `POST /api/cron/team-activity` (cron auth, k8s CronJobs).

## Control panel client certificates (per member)

Added to the scope 2026-12-02: certificates for controller.<root> that work like the admin panel's, for team members.

**Already built and live (same model as admin.<root>):**

| | Admin panel | Controller |
| --- | --- | --- |
| Edge | Traefik `platform-mtls` (RequireAndVerifyClientCert, platform CA) | the same TLS option on controller.<root> |
| Issue | `admin_certificates`, platform CA, delivered once by the certificate portal | `controller_certificates` (OU=Controller, CN = email, 365 days), `portal_certs` role `controller`, emailed portal link |
| When | admin added | member invited, invite resent, member reactivated (`issueMemberCertificate`) |
| Check | `enforceCertGate`, `auth_sessions.cert_cn` | `controllerCertGate` at sign-in: the serial must be the member's own live certificate (or, for the bootstrap owner, their admin one); `controller_sessions.cert_cn` / `cert_serial` |
| Revoke | admin removed / by hand | suspend, remove, access-end sweep, or by hand; revoking also ends their sessions |
| UI | Team tab | Members tab: state, end date, Re-issue, Revoke |

**Additions (built, rotation in dry run):**
1. **Rotation before expiry:** the daily `access_expiry` sweep issues a new certificate to an active member whose live
   one ends within 30 days (and who has no newer one), and emails the portal link. Unlike a manual re-issue, the old
   certificate keeps working until it ends or the member first signs in with the new one (then the older ones are
   revoked), so nobody is locked out between the email and the install.
2. **Lapsed certificates:** the same sweep issues a new one to an active member whose certificate has expired.
3. **Access panel:** a Certificate column beside GitHub, Azure and AWS (No certificate, Not downloaded, Installed,
   Ends in N days, Expired, Revoked) with Re-issue and Revoke, the same endpoints and rules as the Members tab.
4. **Approval:** issuing mints a credential from the platform CA, so the automatic rotation follows the same
   Off / Dry run / Live switch as the cloud systems ("Certificates"), starting in dry run ("would rotate"). Issuing on
   invite and revoking on suspend or removal stay as they are today. Bootstrap owners are never touched.

## Control panel navigation groups

Grouped like the admin panel (`AdminSidebarNav` draws the groups; collapsed captions in `lib/admin/nav.ts`
`GROUP_SHORT`). Each page keeps its own access-area gate; only the grouping changes. Built (presentation only).

| Group | Pages |
| --- | --- |
| (top) | Overview |
| Stores | Stores, Approvals, Store status, Support, Google Ads accounts |
| Billing & pricing | Billing, Pricing, Domains |
| Workflows | Outreach (becomes Workflows at `/workflows` when that branch merges), Templates (Numbers moved to Providers → Numbers on 2026-12-21) |
| Providers | Providers, Central providers, Platform apps |
| Infrastructure | Instances, Clouds & nodes |
| Team & access | Team & access, Audit |
| (bottom) | Settings |

## Rollout

1. Build everything with all systems in `dry_run`; tests mock every SDK. Nothing in a real account changes.
2. The founder sets up the credentials above (steps on the Connectors tab), one system at a time.
3. The founder reviews the dry-run plan per member, then switches that system to `live` in the panel.

## Decisions for the founder

1. The matrix above (especially AWS for manager and finance, and root-repo write for developer and up).
2. The root repo: a second GitHub App with Administration: write (proposed), or move the repo into an org later.
3. Grants only once a member is active (after onboarding), not at invitation.
4. Suspension revokes everything (and reactivation re-grants, with new invitations and passwords).
5. Whether to require 1 approval on `main` before non-founders get write.
6. Certificates: automatic rotation 30 days before expiry with an overlap, re-issue of lapsed ones, behind the
   Certificates switch.
7. The navigation groups above.
