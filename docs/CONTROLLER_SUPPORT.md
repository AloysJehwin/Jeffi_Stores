# Controller Support: owner inbox, Help chat and Tenant 360

Status: built 2026-11-29 (Track F of `docs/plans/CONTROLLER_PANEL_PLAN.md`). Local only; not released.

The platform team answers store owners from **controller.&lt;root&gt;/support**, and looks at any store as a whole from **/support/tenants/&lt;id&gt;** (Tenant 360). Owners write from the ecom WhatsApp number, by email, or from a **Help** button in the ecom dashboard.

## Where owner messages come from

| Source | Entry point | Matched to an owner by |
|---|---|---|
| WhatsApp to the flagship's **ecom** number | Twilio `/api/webhooks/twilio` and AWS `/api/webhooks/aws-messaging`, audience `ecom` | KYC mobile, or the store profile's WhatsApp/phone (last 10 digits) |
| Email to `help@reply.<domain>` | SES `/api/webhooks/ses-inbound` | The owner's sign-in email, only when DMARC (or SPF and DKIM) passed |
| Reply to one of our answers (`help+<token>@reply.<domain>`) | same | The conversation's token, from the same address |
| The ecom dashboard's Help chat | `GET/POST /api/ecom/support` (owner session) | The signed-in owner and the store they have selected |

- These no longer reach the flagship's customer inbox (`support_sessions`). Customer support is unchanged: the customer number and `reply+<store>.<token>` mail still go there. Conversations that landed in the customer inbox before this change stay there.
- An unknown number or an unverified sender still gets a conversation, with no owner. An unverified email gets a system line saying so, so nobody shares account details with a spoofed address.
- WhatsApp media isn't copied; the thread lists what was sent.
- An owner writing again within 7 days of a resolved conversation reopens it. After that, a new conversation starts.

## Owner inbox (/support)

- **Views:** Unassigned, Mine, Open, Pending, Resolved, All, each with counts. Search covers the owner, contact, store, subject and message text. Filter by channel. The list pages by cursor (no `?page`).
- **Status:** an owner message sets **Open**, and a reply that went out sets **Pending** (waiting on the owner). **Resolved** is set by hand.
- **Assignment:** assignees and authors are **controller users** (`controller_users.id`, from the controller's own identity system), never `admins` ids. None exist until that branch merges, so every conversation shows **Unassigned**, "Assign to me" and the Mine view stay hidden, and team messages carry only the author's name. `PLATFORM_MEMBERS` in `OwnerConversation.tsx` is where controller users get listed.
- **Internal notes:** never sent, and never shown in the owner's Help chat.
- **Canned replies:** managed on the Canned replies tab. They are inserted from an inline dropdown in the composer.
- **AI draft:** `POST .../draft` goes through the AI gateway (`aiChat`, feature `owner_support_draft`, namespace `platform`, store pricing). It fills the composer, and nothing is sent until the agent sends it. A message that started from a draft is marked "AI draft".
- **Replies** go out over the channel the owner last used (`lib/owner-support/deliver.ts`):
  - **WhatsApp:** free text from the ecom number inside the 24-hour window (`sendWhatsAppDirect`, audience `ecom`). Outside the window, the approved support template (`sendSupportReplyWhatsApp`).
  - **Email:** `sendAuditedMail` with Reply-To `help+<token>@`, threaded with In-Reply-To.
  - **Help chat:** stored only. The owner sees it on their next poll.
  - These helpers apply the **Site Controls** switches and the wallet gate. They route through messaging-service when `MESSAGING_INLINE=false`.
- **Failed sends:** a refused or failed send keeps the message with status `failed` and the reason, shown as **Couldn't send** with Retry. Locally, messaging-service doesn't run and `MAIL_DISABLED` skips mail, so replies show that state; the tests mock delivery.

## Help chat (ecom dashboard)

- `components/ecom/OwnerHelpChat.tsx`, mounted in `(ecom)/ecom/dashboard/layout.tsx`.
- It is a floating Help button with a panel. The thread polls every 15 s while open and every 60 s while closed, for the unread dot.
- The owner sees their messages and the team's replies on any channel, but not notes, failed sends or who on the team wrote.

## Tenant 360 (/support/tenants/&lt;id&gt;)

You can open it from a conversation ("Tenant 360") or from the Stores list (row action). `lib/owner-support/tenant360.ts` loads each part on its own; a part that can't be read shows as unknown instead of failing the page.

- **Health:** status, servers running, pods ready (fleet read with a 4 s limit).
- **Provisioning timeline:** the job and its steps from `provisioning_step_events` via `describePipeline`.
- **Plan and billing:** subscription, lines and trials.
- **Wallet:** balance and the latest ledger rows.
- **Other sections:** KYC and service approvals, numbers (`tenant_messaging_senders`), owners with their KYC mobile, the store's owner conversations, and its own recent messages (its `message_logs`, read in its tenant context; "couldn't reach" when its DB is down).

**Actions** (`POST /api/admin/ecom/support/tenants/<id>/actions`):

| Action | What it does | Refused when |
|---|---|---|
| `resend_email` `welcome` | `sendStoreLiveEmail` (the store-is-live mail with sign-in details) | the store isn't active, or isn't a store |
| `resend_email` `verification` | `sendKycApprovedEmail`, with the current checkout link while it waits for payment | KYC isn't approved |
| `retry_provisioning` | the same resume as the store page's Retry (`resumeProvisioningJob` + one `advanceProvisioningJob`), optionally from an earlier step | no failed job (the resume's own refusal) |
| `extend_trial` | pushes a trial line's `trial_ends_at` by 1–30 days, clears its reminder so it is sent again, and moves a Showcase site's own trial with it; needs a reason | the line is on a live autopay subscription (Razorpay's first charge date can't move from here), or isn't on trial |

## Access, step-up and audit

- Pages: the controller host's middleware and `ControllerLayout` (`controllerRefusal`) gate them, as for every controller page.
- One helper decides access for pages and APIs: `lib/owner-support/access.ts`.
  - `supportGate(request, action)` for routes: `controllerApiVerdict`, then `controllerSessionVerdict`, so a controller session and, for any write, a fresh step-up are required on any host (the routes also answer under `/api/admin/ecom` on the admin host). StepUpGuard prompts and retries.
  - `supportPageGate(action)` for pages: `controllerRefusal`, 404 otherwise (middleware and `ControllerLayout` refuse first).
  - Both return a `SupportPrincipal` (`adminId`, `controllerUserId`, `name`). When the controller identity branch merges, this file switches to the controller principal and fills `controllerUserId`.
  - **Hook for `support:*`:** `SUPPORT_SCOPES` maps actions (read, reply, manage, tenant_write) to `support:read`, `support:write` and `support:tenants`. `supportScopeRefusal` is the one function to fill in.
- Audit goes through one function, `auditSupport` (`lib/owner-support/audit.ts`), which writes `admin_audit_log` today (metadata `source: 'support'`) and moves to the controller audit table later. It records:
  - conversation changes (status, assignee, store) with a diff;
  - every reply and retry, with channel and outcome;
  - canned reply changes;
  - every Tenant 360 action, refused ones included, with `entityType: 'tenant'`.

## Data

The control-plane tables are in `controller-service/database/control-plane/tables/owner-support.sql`, with constraints, indexes and FKs in the sibling files. No migration is needed.

| Table | Holds |
|---|---|
| `owner_support_conversations` | owner, store, channel, contact, status, `assignee_controller_user_id`, reply token, WhatsApp window, unread count |
| `owner_support_messages` | owner, team and system messages and notes; `author_controller_user_id`; delivery status and error; dedupe on (provider, provider message id) for owner messages |
| `owner_support_canned_replies` | the team's canned replies; `created_by_controller_user_id` |

The `*_controller_user_id` columns are nullable uuids with no FK yet: a TODO in `control-plane/foreign-keys.sql` adds the FKs to `controller_users` when the branches merge.

Applied to the local `jeffi_production_ready` and `jeffi_test`. Production gets them from `release-db.sh` like any new table.

## Code map

- `controller-service/src/lib/owner-support/`:
  - `types.ts` (shared shapes)
  - `store.ts` (SQL)
  - `inbound.ts`
  - `deliver.ts`, `service.ts` (send/retry)
  - `ai-draft.ts`
  - `actions.ts`
  - `tenant360.ts`
  - `access.ts` (the gate), `audit.ts` (the audit writer)
  - `address.ts`
- API:
  - `api/(admin)/admin/ecom/support/{conversations,canned,tenants}/…`
  - `api/(ecom)/ecom/support`
- UI:
  - `components/controller/support/*`
  - `(controller)/controller/support/page.tsx`
  - `support/tenants/[id]/page.tsx`
  - `components/ecom/OwnerHelpChat.tsx`
- Tests:
  - `controller-service/tests/{lib/owner-support,api/admin/ecom/support,api/ecom/support,components/support}`
  - real-DB: `controller-service/integration-tests/api-db/owner-support.test.ts` (`npm run test:db`)

## Not done / follow-ups

- **Owner-facing copy:** the ecom dashboard banners still say "write to support@jeffistores.in". That mailbox isn't SES; pointing owners at the Help chat or `help@reply.<domain>` is a copy change for later.
- **Old ecom conversations:** they stay in the customer inbox. Moving them would need a data migration.
- **WhatsApp media:** attachments aren't stored in the Drive yet, so the team sees file names only.
- **Controller users:** the assignee list, "Mine", author ids and the FKs arrive when the controller identity branch merges (TODOs marked `TODO(controller_users)`).
- **View as owner:** the read-only owner-portal view in Track F of the plan is not built.
