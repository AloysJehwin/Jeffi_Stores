# Controller Support: the inbox, Help chat and Tenant 360

Status: built 2026-11-29 (Track F of `infra/docs/plans/CONTROLLER_PANEL_PLAN.md`); one inbox for owners and Team WhatsApp since 2026-12-25.

The platform team answers store owners from **controller.&lt;root&gt;/support**, and looks at any store as a whole from **/support/tenants/&lt;id&gt;** (Tenant 360). Owners write from the ecom WhatsApp number, by email, or from a **Help** button in the ecom dashboard; leads write to the Team WhatsApp number.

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

## The inbox (/support)

One list for everybody who writes to us: store owners (website chat, email, the ecom WhatsApp number) and people who write to the Team WhatsApp number. There is no second tab for WhatsApp.

- **A person appears once.** `lib/owner-support/inbox.ts` reads `owner_support_conversations` and `team_wa_conversations` in one query and joins them by owner, then by the last ten digits of the phone, then by email. Unread first, then newest; paged by cursor (no `?page`).
- **Views:** Mine, Unassigned, Open, Pending, Automated (a workflow still runs the chat, so it stays out of Open and Unassigned), Resolved, All, each with counts. Channel chips: Website, WhatsApp, Email. Search covers name, store, phone and email.
- **Channel switch.** A person with more than one channel gets `All | Website | WhatsApp | Email` above the thread. Picking one filters the messages, and the reply goes there. In All, the reply goes to the channel of their last message; the composer says which, with Change. The two WhatsApp numbers are one channel here, and the composer names the number the reply leaves from.
- **WhatsApp templates.** The Templates button is always in the WhatsApp composer. Outside the 24-hour window the composer is the template form: "Support reply" is preselected, or staff pick another approved template and fill its fields. Marketing templates need the person's marketing consent and are never offered for owners; templates with a file header can't be sent from here.
- **New conversation** (icon in the list header, `support:write`): an owner, a lead, or a phone number typed by hand. For a typed number the member confirms that the person agreed to be written to; `team_wa_conversations.consent_at` and `consent_by` keep that. WhatsApp starts with a template, email with a subject and text.
- **Status and assignment** belong to the person: a change goes to each of their open conversations and the latest of each kind. An owner message sets **Open**, a reply that went out sets **Pending**, **Resolved** is set by hand.
- **Internal notes** are never sent, and never shown in the owner's Help chat. **Canned replies** are managed on their own tab and inserted from the composer.
- **AI draft** goes through the AI gateway (`aiChat`, feature `owner_support_draft`, namespace `platform`, store pricing). It fills the composer; nothing is sent until the member sends it.
- **Sending** (`reply.ts`, `deliver.ts`, `templates.ts`): the server checks that the channel can reach the person and refuses with a code (`window_closed`, `no_consent`, `opted_out`, `template_unavailable`…). Email goes through `sendAuditedMail` with Reply-To `help+<token>@`; Help chat messages are stored and shown on the owner's next poll. The **Site Controls** switches and the wallet gate apply, and messages route through messaging-service when `MESSAGING_INLINE=false`.
- **Failed sends** stay in the thread as **Couldn't send**, with the reason and Retry. Locally, messaging-service doesn't run and `MAIL_DISABLED` skips mail, so replies show that state; the tests mock delivery.
- **Old links** still open the right person: `?c=<id>`, `?tab=team&c=<id>`; `?tab=canned` opens the canned replies.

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
  - `supportGate(request, action)` for routes: a controller session (`requireController`) with the scope the action needs in `SUPPORT_SCOPES` (`support:read` or `support:write`), and a fresh step-up for any write. StepUpGuard prompts and retries.
  - `supportPageGate(action)` for pages: 404 otherwise (middleware and `ControllerLayout` refuse first).
  - Both return a `SupportPrincipal` (`controllerUserId`, `name`, `email`, `role`): the controller member who acts.
- Audit goes through one function, `auditSupport` (`lib/owner-support/audit.ts`), which writes `controller_audit_log` (metadata `source: 'support'`). It records:
  - conversation changes (status, assignee, store) with a diff;
  - every reply, template, new conversation and retry, with channel and outcome;
  - canned reply changes;
  - every Tenant 360 action, refused ones included, with `entityType: 'tenant'`.

## Data

The control-plane tables are in `controller-service/database/control-plane/tables/owner-support.sql`, with constraints, indexes and FKs in the sibling files. No migration is needed.

| Table | Holds |
|---|---|
| `owner_support_conversations` | owner, store, channel, contact, status, `assignee_controller_user_id`, reply token, WhatsApp window, unread count |
| `owner_support_messages` | owner, team and system messages and notes; `author_controller_user_id`; delivery status and error; dedupe on (provider, provider message id) for owner messages |
| `team_wa_conversations`, `team_wa_messages` | the Team WhatsApp chats; `consent_at` and `consent_by` for a number a member typed in |
| `owner_support_canned_replies` | the team's canned replies; `created_by_controller_user_id` |

Assignees and authors are `controller_users`. The Team WhatsApp tables are in `controller-service/database/platform-only/tables/team-whatsapp.sql`. Production gets new columns from `release-db.sh`.

## Code map

- `controller-service/src/lib/owner-support/`:
  - `types.ts` (shared shapes)
  - `inbox.ts` (the one list and a person's thread), `person-patch.ts` (status, assignee, store)
  - `reply.ts`, `templates.ts`, `start.ts` (new conversations)
  - `store.ts` (SQL)
  - `inbound.ts`
  - `deliver.ts`, `service.ts` (send/retry)
  - `ai-draft.ts`
  - `actions.ts`
  - `tenant360.ts`
  - `access.ts` (the gate), `audit.ts` (the audit writer)
  - `address.ts`
- API:
  - `api/(admin)/admin/ecom/support/{people,templates,start}/…` (the inbox), `…/{conversations,team-whatsapp,canned,tenants}/…`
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
- **View as owner:** the read-only owner-portal view in Track F of the plan is not built.
