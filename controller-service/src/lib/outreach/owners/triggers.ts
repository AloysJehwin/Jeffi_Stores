import { controlPlanePool } from '@/lib/tenant-registry'
import { outreachPool } from '../db'
import { triggerNode } from '../workflows/graph'
import { isOwnerEvent, OWNER_TRIGGER_EVENTS, type OwnerTriggerEvent } from '../workflows/node-manifest'
import { startRun } from '../workflows/runs'
import type { WorkflowGraph } from '../workflows/types'
import { findTenant, upsertOwnerContact } from './contacts'

// Platform events for store-owner workflows (infra/docs/plans/PLATFORM_AGENTS.md). The cron (outreach-triggers) calls
// startOwnerEventRuns: for every active workflow whose trigger.event is one of these, it finds the
// stores the event is true for and starts a run for each store's owner. The event is a condition that stays true, so
// a run is only started when the workflow has not already run for that store and event within the event's cooldown;
// the source_ref (workflow, store, event, IST day) is the hard guard against two runs in one day.

export interface OwnerEventStarts {
  workflows: number
  candidates: number
  started: number
  skipped: number
}

export interface OwnerCandidate {
  tenantId: string
  ownerId: string
  storeName: string
  /** What the event measured; it rides in the run's trigger data. */
  data: Record<string, unknown>
}

const PER_WORKFLOW = 50
const INLINE_START = 10
const IST_MS = 330 * 60_000
const DAY_MS = 86_400_000

/** Days before the same event may start a second run for the same store in the same workflow. */
export const COOLDOWN_DAYS: Record<OwnerTriggerEvent, number> = {
  'trial.ending': 3,
  'wallet.low': 7,
  'kyb.pending': 7,
  'kyb.rejected': 7,
  'setup.stalled': 14,
  'store.inactive': 30,
  'whatsapp.unlinked': 14,
}

const log = (msg: string, e?: unknown) => console.error(`[owner-triggers] ${msg}`, e instanceof Error ? e.message : e ?? '')

/** The workflow's own number of days, else the event's default; always a whole number from 1 to 365. */
export function daysFor(event: OwnerTriggerEvent, config: Record<string, unknown> | undefined): number {
  const given = Number(config?.days)
  if (Number.isFinite(given) && given >= 1) return Math.min(Math.floor(given), 365)
  return OWNER_TRIGGER_EVENTS.find(e => e.value === event)?.days ?? 1
}

/** The IST calendar day, so "today" matches the owner's day and the calling window. */
export const istDay = (now: Date): string => new Date(now.getTime() + IST_MS).toISOString().slice(0, 10)

export const sourceRefFor = (event: string, tenantId: string, now: Date): string => `owner:${event}:${tenantId}:${istDay(now)}`

// One owner per store (the first who owns it); stores that are not live customers (the flagship, terminated ones) never match.
const storeOwner = (join = '') => `
  FROM tenants t ${join}
  JOIN LATERAL (
    SELECT ot.owner_id FROM owner_tenants ot WHERE ot.tenant_id = t.id AND ot.role = 'owner' ORDER BY ot.created_at LIMIT 1
  ) first_owner ON true
  JOIN owners o ON o.id = first_owner.owner_id
  WHERE t.kind = 'store' AND o.phone IS NOT NULL AND o.phone_verified_at IS NOT NULL`
const KYC_JOIN = 'JOIN tenant_kyc k ON k.tenant_id = t.id'
const ACTIVE = `AND t.status = 'active'`
// Verification happens before a store is live too.
const NOT_ENDED = `AND t.status NOT IN ('terminated', 'rejected', 'suspended')`
const SELECT = `SELECT t.id AS tenant_id, o.id AS owner_id, t.display_name AS store_name`

type Row = { tenant_id: string; owner_id: string; store_name: string } & Record<string, unknown>
const toCandidate = (r: Row, data: Record<string, unknown> = {}): OwnerCandidate => ({ tenantId: r.tenant_id, ownerId: r.owner_id, storeName: r.store_name, data })
const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : String(v))
const num = (v: unknown): number | null => (v == null || Number.isNaN(Number(v)) ? null : Number(v))

type Finder = (days: number, now: Date, limit: number) => Promise<OwnerCandidate[]>

const FINDERS: Record<OwnerTriggerEvent, Finder> = {
  // A trial on any billing line (the store plan or a Showcase site) that ends within the next `days` days.
  async 'trial.ending'(days, now, limit) {
    const r = await controlPlanePool().query(
      `SELECT DISTINCT ON (t.id) t.id AS tenant_id, o.id AS owner_id, t.display_name AS store_name, bl.trial_ends_at, bl.kind AS line_kind
         FROM billing_lines bl
         JOIN tenants t ON t.id = bl.tenant_id
         JOIN LATERAL (SELECT ot.owner_id FROM owner_tenants ot WHERE ot.tenant_id = t.id AND ot.role = 'owner' ORDER BY ot.created_at LIMIT 1) first_owner ON true
         JOIN owners o ON o.id = first_owner.owner_id
        WHERE bl.status = 'trial' AND bl.trial_ends_at > $1 AND bl.trial_ends_at <= $2
          AND t.kind = 'store' AND t.status NOT IN ('terminated', 'rejected', 'suspended')
          AND o.phone IS NOT NULL AND o.phone_verified_at IS NOT NULL
        ORDER BY t.id, bl.trial_ends_at
        LIMIT $3`,
      [now, new Date(now.getTime() + days * DAY_MS), limit]
    )
    return (r.rows as Row[]).map(row => {
      const ends = iso(row.trial_ends_at)
      return toCandidate(row, { trial_ends_at: ends, days_left: ends ? Math.max(0, Math.ceil((Date.parse(ends) - now.getTime()) / DAY_MS)) : null, line_kind: row.line_kind })
    })
  },

  // Balance under the store's own minimum; a wallet that never blocks (unlimited) has nothing to top up.
  async 'wallet.low'(_days, _now, limit) {
    const r = await controlPlanePool().query(
      `${SELECT}, w.balance, w.min_balance ${storeOwner('JOIN tenant_wallets w ON w.tenant_id = t.id')} ${ACTIVE}
         AND NOT w.unlimited AND w.balance < w.min_balance
       ORDER BY t.created_at LIMIT $1`,
      [limit]
    )
    return (r.rows as Row[]).map(row => toCandidate(row, { balance: num(row.balance), min_balance: num(row.min_balance) }))
  },

  // Verification submitted and still waiting after `days` days.
  async 'kyb.pending'(days, now, limit) {
    const r = await controlPlanePool().query(
      `${SELECT}, k.created_at AS since ${storeOwner(KYC_JOIN)} ${NOT_ENDED}
         AND k.status = 'pending' AND k.created_at <= $1
       ORDER BY k.created_at LIMIT $2`,
      [new Date(now.getTime() - days * DAY_MS), limit]
    )
    return (r.rows as Row[]).map(row => toCandidate(row, { since: iso(row.since) }))
  },

  // Verification the team rejected; the reviewer's note says what to fix.
  async 'kyb.rejected'(_days, _now, limit) {
    const r = await controlPlanePool().query(
      `${SELECT}, k.reviewer_note AS reason, k.reviewed_at ${storeOwner(KYC_JOIN)} ${NOT_ENDED}
         AND k.status = 'rejected'
       ORDER BY k.reviewed_at DESC NULLS LAST LIMIT $1`,
      [limit]
    )
    return (r.rows as Row[]).map(row => toCandidate(row, { reason: typeof row.reason === 'string' ? row.reason.slice(0, 300) : null }))
  },

  // Live for `days` days and still missing the steps the control plane can see: approved verification, a verified payout account.
  async 'setup.stalled'(days, now, limit) {
    const r = await controlPlanePool().query(
      `${SELECT},
              NOT EXISTS (SELECT 1 FROM tenant_kyc k WHERE k.tenant_id = t.id AND k.status = 'approved') AS missing_kyb,
              NOT EXISTS (SELECT 1 FROM tenant_bank_accounts b WHERE b.tenant_id = t.id AND b.verification_status = 'verified') AS missing_bank
         ${storeOwner()} ${ACTIVE} AND t.created_at <= $1
         AND (NOT EXISTS (SELECT 1 FROM tenant_kyc k WHERE k.tenant_id = t.id AND k.status = 'approved')
              OR NOT EXISTS (SELECT 1 FROM tenant_bank_accounts b WHERE b.tenant_id = t.id AND b.verification_status = 'verified'))
       ORDER BY t.created_at LIMIT $2`,
      [new Date(now.getTime() - days * DAY_MS), limit]
    )
    return (r.rows as Row[]).map(row => toCandidate(row, { missing: [row.missing_kyb ? 'verification' : null, row.missing_bank ? 'payout account' : null].filter(Boolean) }))
  },

  // Older than `days` days and no payment on the store in that time. Logins are not in the control plane, so orders are the signal.
  async 'store.inactive'(days, now, limit) {
    const since = new Date(now.getTime() - days * DAY_MS)
    const r = await controlPlanePool().query(
      `${SELECT}, (SELECT max(x.occurred_at) FROM tenant_transactions x WHERE x.tenant_id = t.id) AS last_order_at
         ${storeOwner()} ${ACTIVE} AND t.created_at <= $1
         AND NOT EXISTS (SELECT 1 FROM tenant_transactions x WHERE x.tenant_id = t.id AND x.occurred_at > $1)
       ORDER BY t.created_at LIMIT $2`,
      [since, limit]
    )
    return (r.rows as Row[]).map(row => toCandidate(row, { last_order_at: iso(row.last_order_at), days }))
  },

  // Live for `days` days and no active WhatsApp number for the store's customers.
  async 'whatsapp.unlinked'(days, now, limit) {
    const r = await controlPlanePool().query(
      `${SELECT} ${storeOwner()} ${ACTIVE} AND t.created_at <= $1
         AND NOT EXISTS (SELECT 1 FROM tenant_messaging_senders s WHERE s.tenant_id = t.id AND s.channel = 'whatsapp' AND s.audience = 'customer' AND s.status = 'active')
       ORDER BY t.created_at LIMIT $2`,
      [new Date(now.getTime() - days * DAY_MS), limit]
    )
    return (r.rows as Row[]).map(row => toCandidate(row))
  },
}

/** The stores one event is true for, at most `limit`. Exported for the tests. */
export const findOwnerEventCandidates = (event: OwnerTriggerEvent, days: number, now: Date, limit = PER_WORKFLOW * 4): Promise<OwnerCandidate[]> => FINDERS[event](days, now, limit)

/** The run's input: plain fields (see eventInputs), what the event measured beside them, and the older tenant/owner/store keys. */
export function ownerEventData(event: string, c: OwnerCandidate, contact: { phone: string; owner_name: string | null }, storeSlug: string | null): Record<string, unknown> {
  const d = c.data
  const daysLeft = d.days_left ?? (typeof d.days === 'number' ? d.days : null)
  const amount = d.balance ?? null
  return {
    ...d,
    event,
    phone: contact.phone,
    owner_name: contact.owner_name,
    store_name: c.storeName,
    store_slug: storeSlug,
    tenant_id: c.tenantId,
    ...(daysLeft != null ? { days_left: daysLeft } : {}),
    ...(amount != null ? { amount } : {}),
    tenant: c.tenantId,
    owner: c.ownerId,
    store: c.storeName,
  }
}

interface OwnerWorkflow {
  id: string
  slug: string
  graph: WorkflowGraph
}

async function activeOwnerWorkflows(): Promise<{ wf: OwnerWorkflow; event: OwnerTriggerEvent; config: Record<string, unknown> }[]> {
  const r = await outreachPool().query(
    `SELECT w.id, w.slug, v.graph AS version_graph FROM workflows w JOIN workflow_versions v ON v.id = w.current_version_id
      WHERE w.scope = 'outreach' AND w.status = 'active' AND w.archived_at IS NULL`
  )
  const out: { wf: OwnerWorkflow; event: OwnerTriggerEvent; config: Record<string, unknown> }[] = []
  for (const row of r.rows ?? []) {
    const graph = row.version_graph as WorkflowGraph
    const trigger = triggerNode(graph)
    const event = trigger?.type === 'trigger.event' ? trigger.config?.event : null
    if (isOwnerEvent(event)) out.push({ wf: { id: row.id, slug: row.slug, graph }, event, config: trigger!.config })
  }
  return out
}

/**
 * The outreach-triggers cron's second poll (beside startEventTriggeredRuns): platform events for owner workflows. One
 * workflow failing never stops the others.
 */
export async function startOwnerEventRuns(now: Date = new Date()): Promise<OwnerEventStarts> {
  const sum: OwnerEventStarts = { workflows: 0, candidates: 0, started: 0, skipped: 0 }
  const found = new Map<string, OwnerCandidate[]>()
  for (const { wf, event, config } of await activeOwnerWorkflows()) {
    sum.workflows++
    try {
      const days = daysFor(event, config)
      const key = `${event}:${days}`
      if (!found.has(key)) found.set(key, await findOwnerEventCandidates(event, days, now))
      const candidates = found.get(key)!
      sum.candidates += candidates.length
      // Stores this workflow already ran for inside the cooldown (the event stays true until the owner acts).
      const recent = new Set<string>(
        ((await outreachPool().query(
          `SELECT DISTINCT split_part(source_ref, ':', 3) AS tenant_id FROM workflow_runs
            WHERE workflow_id = $1 AND source_ref LIKE $2 AND started_at > $3`,
          [wf.id, `owner:${event}:%`, new Date(now.getTime() - COOLDOWN_DAYS[event] * DAY_MS)]
        )).rows ?? []).map((r: { tenant_id: string }) => r.tenant_id)
      )
      let started = 0
      for (const c of candidates) {
        if (started >= PER_WORKFLOW) break
        if (recent.has(c.tenantId)) continue
        const made = await upsertOwnerContact({ ownerId: c.ownerId, tenantId: c.tenantId })
        if (!made.ok) {
          sum.skipped++
          continue
        }
        const slug = (await findTenant(c.tenantId).catch(() => null))?.slug ?? null
        const r = await startRun({
          workflowId: wf.id,
          subject: { type: 'contact', id: made.contact.id },
          source: 'event',
          sourceRef: sourceRefFor(event, c.tenantId, now),
          triggerData: ownerEventData(event, c, made.contact, slug),
          advance: sum.started < INLINE_START,
        })
        if ('run' in r) {
          sum.started++
          started++
        } else sum.skipped++
      }
    } catch (e) {
      log(`event poll of ${wf.slug} failed`, e)
    }
  }
  return sum
}
