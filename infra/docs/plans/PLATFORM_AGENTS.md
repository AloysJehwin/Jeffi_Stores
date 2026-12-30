# Platform agents: the controller's agents, built from modules

Status: in progress (2026-12-02). Follows `WORKFLOWS_PLATFORM.md`.

## Where agents live

- **Controller** (Jeffi Stores running its own business): agents for **business leads** (the Showcase pipeline) and
  for **store owners** (our customers: setup, KYB, trial, wallet, WhatsApp and domain, support).
- **Admin panel** (each store for its own shoppers): post-order review, COD confirmation, abandoned checkout, customer
  support, payment reminder, delivery check, feedback, win-back, shopping assistant, reorder. The admin panel already
  runs most of this per store (29 campaign scenarios, the support AI, the WhatsApp copilot, the reply engine, auto
  tasks). Shopper agents leave the controller's catalog and templates now. Their code is parked for the admin panel,
  and anything already running for the flagship keeps running until the admin panel has the same.

## The model

- **Module**: one job in a conversation. It has instructions per channel, the tools it may use, the facts it reads,
  what it records and when it is done. Examples: greeting, consent, discovery, pitch, objections, details, preview,
  changes, publish, claim, callback, wrap-up.
- **Agent**: a persona, an audience, channels and an ordered list of modules (its playbook), with a goal and outcomes.
  A small agent is one module (the WhatsApp consent agent); the Showcase call agent is a playbook of ten.
- **Workflow**: chains agents and nodes. State travels on the contact (details known, consent, site status, outcome),
  so a WhatsApp details agent picks up where the call stopped.
- Rules code always adds, whatever the modules say: AI disclosure, opt-out at once, never claim a tool worked unless
  it returned ok, the calling window, no invented prices.

## Lead agents (Showcase, broken down)

Greeter · Consent · Discovery · Qualifier · Pitch · Objections · Details · Preview guide · Changes · Publisher · Claim
nudger · Callback · Wrap-up. **Showcase offer (modular)** is the playbook of them that matches today's default; the
default skill stays as it is so live calls do not change until the modular one has been tried.

## Store-owner agents (new audience `owner`)

Onboarding coach (next setup step), KYB follow-up (missing or rejected documents), Trial conversion (plans from the
plans table, no invented prices), Wallet top-up, WhatsApp link helper, Domain helper, Store reactivation, Owner support
desk (answers, owner ticket, hand-off). Reached on the platform's own number (the `ecom` sender); replies to an owner
with a run waiting go to the workflow before the owner support inbox.

Tools (read the store's state through the existing control-plane helpers): `getStoreStatus`, `getSetupChecklist`,
`getKybStatus`, `getWalletStatus`, `getPlanOptions`, `sendOwnerLink`, `createOwnerTicket`, plus `handOff`, `optOut`,
`logOutcome`, `scheduleCallback`.

Platform events for workflows: `trial.ending`, `wallet.low`, `kyb.pending`, `kyb.rejected`, `setup.stalled`,
`store.inactive`, `whatsapp.unlinked`.

Data: `owner` in the skill, workflow and contact audience checks; `outreach_contacts.tenant_id` for an owner contact.

## Admin panel (next phase)

Workflows and agents per store: move the engine to shared code with tenant scope (`WORKFLOWS_BEYOND_OUTREACH.md`
phases 2-3), re-home the parked shopper agents there beside campaigns.
