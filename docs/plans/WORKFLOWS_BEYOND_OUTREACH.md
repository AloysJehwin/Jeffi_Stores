# Workflows beyond outreach: n8n's model applied to all of Jeffi

Status: exploration, 2026-12-02. It builds on [OUTREACH_WORKFLOWS.md](OUTREACH_WORKFLOWS.md), the v1 engine now
being built for the flagship's outreach. The founder's ask: the WhatsApp flow was one example; think n8n-wide, cover
the other scenarios, and say how well it can be done.

## 1. What n8n is made of, and where we stand

| n8n concept | What it does | Jeffi v1 (building) | To reach parity |
|---|---|---|---|
| Triggers | Manual, webhook, schedule (cron), app events (poll or push), form, chat, email, error, sub-workflow | Manual, list, webhook; store events (polled every 10 min) | **Schedule**, real-time **event bus**, **form** (we host forms already), inbound-message, error trigger, sub-workflow trigger |
| Core logic | IF, Switch, Merge, Loop over items, Wait, Set, Filter, Sort, Aggregate, Split out, Stop and error | IF, Switch, Set, End, Delay, Wait for reply or event | **Parallel branches + Merge (join)**, **For each** (fan-out child runs, optional join), Filter/Aggregate, Stop and error, **retry with backoff** per node |
| Data model | Every node passes an array of items; expressions `{{ $json.x }}` are JavaScript | One run per subject; `{{path}}` templates, no code | Keep per-subject runs (right for long waits); add **For each** for batches; a **safe expression language** (JSONata-style, sandboxed), never raw JS |
| Code node | JS or Python | None | Only sandboxed (isolated-vm, CPU/memory/time caps, no network), platform admins first. High-risk item. |
| AI | Agent node with tools, memory, vector stores, classifiers, extractors | AI agent (our skills + 42 tools), classify, respond, all via the gateway with billing | **Extract fields** node, **memory** per subject (conversation summary), knowledge base (catalog/FAQ retrieval), MCP tools |
| Human in the loop | "Send and wait for approval" (Slack, email, form) | Hand-off to a person (ends automation) | **Approval node**: owner/staff approves in the admin, WhatsApp or email, then the run continues on approved, rejected or timeout |
| Credentials | Encrypted store, OAuth2 | Uses the platform's and the store's saved integrations; nodes never hold keys | Same rule, extended per tenant (`tenant_integration_credentials`), so nodes reference "the store's Amazon account", never a key |
| Executions | History, retry, partial re-run, pinned test data | Per-run step log, run view, test runs that require production's inputs | **Replay from a step**, retention policy, pinned sample payloads per trigger (the same "test = production inputs" rule) |
| Sub-workflows | Execute workflow / called by another | None | **Run workflow** node (call and optionally wait), shared building blocks |
| Error handling | Per-node retry, error workflow | `error` ports, run fails with a message | Per-node retry policy, a workflow-level **on failure** path, alert to the owner |
| Scale | Queue mode with workers | Cron tick (2 min) + immediate resume on events, lease per run | A worker queue (Redis, already deployed) when volume needs it; per-tenant concurrency and quotas |
| Collaboration | Projects, RBAC, versions, environments | Versions, draft/published, controller scopes | Store-owner roles in the admin, a template gallery, export/import as JSON (n8n-compatible import is possible for simple graphs) |
| Integrations | 400+ nodes | Our domain tools + HTTP + webhook | Domain nodes per service (below); HTTP covers the long tail; n8n/Zapier interop via webhook + HTTP |

**How well it fits:** the engine shape (graph, typed nodes, ports, durable waits, runs, steps, versions, canvas) is the
same as n8n's and is already generic. What isn't generic yet is the *scope*. v1 runs only in the flagship DB, its runs
belong to an outreach contact, and its triggers are polled. Most of the work below is that scope work, not new engine
ideas.

## 2. Scenarios across the product

✅ v1 covers it · 🟡 needs new nodes on the v1 engine · 🔴 needs new infrastructure (tenant scope, event bus, schedule, batch, approvals)

### Sales and outreach (Jeffi Stores' own pipeline)
| # | Scenario | Shape | Status |
|---|---|---|---|
| 1 | Cold call → build site on the call → WhatsApp preview | list → call → build → link → wait reply → publish/hand off | ✅ |
| 2 | Multi-channel cadence | WhatsApp → wait 2d → SMS → wait → call → email → stop on any reply | 🟡 email node, "stop on reply" across waits |
| 3 | Speed-to-lead | website form / Meta lead ad → call within 5 min | ✅ webhook; 🟡 Meta Lead Ads trigger |
| 4 | Trial nurture after a claim | claim → day 1/3/6 nudges → not published by day 5 → call → trial ending → offer | 🔴 platform events (signup, claim, publish, trial end) |
| 5 | Win-back of lapsed stores | every Monday → stores inactive 30d → personalised AI WhatsApp | 🔴 schedule + segment query |

### Store owners' automations (every tenant)
| # | Scenario | Shape | Status |
|---|---|---|---|
| 6 | COD confirmation | COD order → template → wait reply → classify → confirm / cancel / call | ✅ for Jeffi Stores; 🔴 per tenant |
| 7 | Abandoned cart recovery | checkout abandoned → 1h WhatsApp → 24h with a generated coupon → stop on purchase | 🟡 coupon node, "order placed" wait; 🔴 real-time event |
| 8 | Review + recovery | delivered → 2d review link → rating ≤3 → staff task + apology | ✅ (tools exist); 🔴 per tenant |
| 9 | Low stock → purchase order | stock below threshold → draft PO (document-service) → owner approves → send to supplier | 🔴 stock event, approval node; 🟡 PO node |
| 10 | Order paperwork | paid order → GST invoice → e-way bill if needed → label → notify | 🟡 document + shipping nodes |
| 11 | RTO / returns | RTO marked → reason classify → refund to wallet or reattempt | 🟡 refund/reattempt nodes |
| 12 | Marketplace sync | Amazon/Flipkart order → decrement stock everywhere; price change → push to channels | 🟡 marketplace nodes; 🔴 batch (For each) |
| 13 | Birthdays and anniversaries | daily → customers with birthday → offer | 🔴 schedule + segment |
| 14 | Back in stock | restocked → notify everyone who asked | 🔴 product event + For each |
| 15 | WhatsApp support desk | any inbound question → AI answer from catalog/FAQ/order → hand off when unsure | 🟡 inbound-message trigger, knowledge node |

### Marketing and content
| # | Scenario | Shape | Status |
|---|---|---|---|
| 16 | New product → social post | product published → AI caption + image → owner approves → Instagram/Facebook | 🟡 social nodes; 🔴 approval |
| 17 | Segment broadcast | segment → WhatsApp in batches within quotas → report | 🔴 For each with rate limits |
| 18 | Ads guardrail | daily → Meta/Google spend vs ROAS → pause ad set or alert | 🟡 ads nodes; 🔴 schedule |

### Platform operations (controller)
| # | Scenario | Shape | Status |
|---|---|---|---|
| 19 | Provisioning failed | event → retry once → page the on-call | 🔴 internal events |
| 20 | Wallet running low | balance < threshold → notify owner with top-up link → escalate | 🟡 wallet node; 🔴 event |
| 21 | KYB review | documents uploaded → OCR checks → approve, or ask for what's missing | 🟡 KYB/OCR nodes; 🔴 approval |
| 22 | Daily owner report | 8am → yesterday's numbers → AI summary → WhatsApp/email | 🔴 schedule; 🟡 metrics node |

**Coverage today:** of the 22, 4 run on v1 as built (for Jeffi Stores). Another 6 need only new nodes. The other 12
need the scope work: tenant scope, an event bus, schedules, For each and approvals.

## 3. What "general" needs (the scope work)
1. **Generic runs.** A run belongs to a *subject*, not always an outreach contact: `subject_type` (contact, customer,
   order, product, store, none) and `subject_id`.
   - Outreach keeps using contacts.
   - Store automations run per order or customer.
   - Schedules can run with no subject.
2. **Tenant scope.**
   - The workflow tables go in the tenant schema set. Every store DB gets them, and so does the flagship DB, so
     outreach uses the same tables.
   - The engine's cron fans out per tenant (the controller already fans out per tenant for crons).
   - Billing goes to the tenant's wallet through `billingTenantId()`.
   - Credentials are the tenant's saved integrations.
3. **Event bus.** An outbox table in each DB that store code writes to in the same transaction as the change
   (order.placed, order.delivered, stock.low, product.published, payment.failed, customer.created…).
   - A dispatcher starts or resumes runs within seconds.
   - It replaces the 10-minute SQL polling for triggers.
4. **Schedule trigger.** A cron expression in the store's timezone. Optionally a segment query picks the subjects, and
   For each fans out.
5. **For each, Merge and parallel branches.**
   - For each starts one child run per item, in batches with a rate limit, and can join on all, any or none.
   - Parallel branches join at a Merge node.
6. **Approval node.** It notifies the approver (admin bell, WhatsApp or email with signed links). The run waits for
   approved, rejected or timeout. It reuses the wait machinery.
7. **Safe expressions.** A small sandboxed expression language for conditions and mapping (no JS). A sandboxed code
   node comes later, admins only.
8. **Store-facing builder.** The same canvas in the store admin, with roles, a template gallery per industry,
   per-tenant quotas, and run history the owner can read.
9. **Node packs per domain.** The v1 `tool` node already reaches the 42 outreach tools. Each service adds a pack next
   to its code (orders, catalog, documents, shipping, marketplaces, social, ads, wallet, KYB), registered in the
   manifest, so the canvas picks them up with no UI change.

## 4. Phases and honest effort (agent-built, coordinator-reviewed)

| Phase | Contents | Size |
|---|---|---|
| 1 (now) | Outreach workflows for Jeffi Stores: the v1 engine, 26 node types, canvas, runs, test parity | in this PR |
| 2 | Generic subject + tenant scope + event outbox + schedule + For each/Merge + approval + email/coupon/order/document nodes | ~2–3 weeks |
| 3 | Store-facing builder in the admin, template gallery, per-tenant quotas and billing, marketplace/social/ads/wallet node packs | ~2–3 weeks |
| 4 | Safe expressions, sub-workflows, AI memory and knowledge, replay from a step, sandboxed code node (admins), worker queue | ~2 weeks |

**Risks:**
- The event bus touches every write path that emits an event.
- Tenant fan-out multiplies cron load.
- A store-facing code node is a security boundary; it stays out until it's sandboxed and reviewed.
- Quotas and consent must hold per tenant: a store's automation can't spam or skip DND.

## 5. Decision (made 2026-12-02: generalise now)
The founder chose to generalise. v1 ships the general tables (`workflows`, `workflow_versions`, `workflow_runs` and
`workflow_steps`, in the tenant set, with runs on a subject). See OUTREACH_WORKFLOWS.md, Data model. The original
proposal follows.

**Generalise the v1 schema before it ships.** Today v1 creates outreach-only tables (`outreach_workflows`…, runs tied
to `contact_id`, flagship DB only). The cheapest moment to change that is now, before any production data exists:
- name the tables `workflows`, `workflow_versions`, `workflow_runs` and `workflow_steps`;
- add `scope` (outreach, store, platform) and `subject_type` / `subject_id` (keeping `contact_id` for outreach);
- place them in the tenant schema set.

After release, the same change means migrating live runs. Recommendation: generalise now. It costs about half a day on
the in-flight work and no behaviour change for outreach.
