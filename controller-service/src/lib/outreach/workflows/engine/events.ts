import { outreachPool } from '../../db'
import { normalizePhone } from '../../phone'
import type { OutreachContact } from '../../types'
import { nodePorts } from '../node-manifest'
import { executorOf } from '../library/registry'
import { isKeepWaiting, type KeepWaiting, type ReWait, type ResumeResult } from '../nodes/types'
import { logRunEvent } from '../run-log'
import { toRun } from '../runs'
import { drainInbox } from '../inbox'
import { SUBJECT_TYPES, type WaitSpec, type WorkflowEvent, type WorkflowRunRow } from '../types'
import { advanceRun } from './drive'
import { loadLiveBranches, writeBranch } from './branches'
import { claim, freshContact, load, log, nodeContext, save } from './state'

// ---- events and timeouts ----

export async function resumeFor(run: WorkflowRunRow, what: WorkflowEvent | 'timeout'): Promise<ResumeResult | KeepWaiting | ReWait | null> {
  const l = await load(run)
  if (l?.graph.engine === 'items') {
    // Items runs resume inside their own engine: the event (or timeout) is handed over as is.
    const { itemsResume } = await import('../items/drive')
    return itemsResume(what)
  }
  const node = l?.nodes.get(run.wait?.nodeId ?? '')
  if (!l || !node) return null
  const fallback = (): ResumeResult => {
    const ports = nodePorts(node)
    return what === 'timeout' ? { port: ports.includes('timeout') ? 'timeout' : ports.includes('failed') ? 'failed' : ports[0] ?? 'out', output: { timedOut: true } } : { port: ports[0] ?? 'out', output: { ...what.data }, heard: what.kind }
  }
  const exec = executorOf(node.type)
  if (!exec?.resume) return fallback()
  try {
    const contact = await freshContact(run.subject_id)
    if (!contact) return fallback()
    const out = await exec.resume(await nodeContext(run, l, node, contact, new Date()), what)
    return what !== 'timeout' && out && !isKeepWaiting(out) ? { ...out, heard: what.kind } : out
  } catch (e) {
    log(`resume of ${node.type} failed`, e)
    return fallback()
  }
}

// A list in `match` accepts any of its values (a team waiting on several jobs).
const matches = (wait: WaitSpec | null, data: Record<string, unknown>): boolean =>
  !!wait && Object.entries(wait.match ?? {}).every(([k, v]) => (Array.isArray(v) ? v.some(x => String(x) === String(data?.[k])) : String(data?.[k]) === String(v)))

// How strongly a wait claims an event: the first of its `prefer` entries the data matches (lower goes first), else none.
const NO_CLAIM = 1e6
export const claimOf = (wait: WaitSpec | null, data: Record<string, unknown>): number => {
  const i = (wait?.prefer ?? []).findIndex(m => !!m && Object.keys(m).length > 0 && matches({ ...wait!, match: m }, data))
  return i < 0 ? NO_CLAIM : i
}

/** A resume that is not done: saves the node's progress (and a narrowed match) on the run, which stays parked. False when the run could not be claimed. */
async function keepWaiting(runId: string, k: KeepWaiting, waitNodeId: string | null = null, branchId: string | null = null): Promise<boolean> {
  const run = await claim(runId, new Date(), branchId ? null : waitNodeId)
  if (!run) return false
  if (branchId) {
    // A parallel branch keeps its own wait on its row.
    const b = (await loadLiveBranches(run.id)).find(x => x.id === branchId)
    const id = b?.wait?.nodeId
    if (b && b.status === 'waiting' && b.wait && id && (!waitNodeId || id === waitNodeId)) {
      const prev = run.context.nodes[id]
      run.context.nodes[id] = { ...(prev && typeof prev === 'object' ? (prev as Record<string, unknown>) : {}), ...(k.progress ?? {}) }
      if (k.match) b.wait = { ...b.wait, match: k.match }
      await save(run, false, q => writeBranch(q, b))
    } else await outreachPool().query(`UPDATE workflow_runs SET lease_until = NULL WHERE id = $1`, [run.id])
    return true
  }
  const id = run.wait?.nodeId
  if (run.wait && id) {
    const prev = run.context.nodes[id]
    run.context.nodes[id] = { ...(prev && typeof prev === 'object' ? (prev as Record<string, unknown>) : {}), ...(k.progress ?? {}) }
    if (k.match) run.wait = { ...run.wait, match: k.match }
    await save(run, false)
  } else {
    await outreachPool().query(`UPDATE workflow_runs SET lease_until = NULL WHERE id = $1`, [run.id])
  }
  return true
}

// ---- the inbox (workflow_events): store first, then deliver; inbox.ts retries ----

export const INBOX_RETRY_MS = 15_000
export const INBOX_UNMATCHED_MS = 15 * 60_000
export const INBOX_MAX_ATTEMPTS = 20

/** 'none': any wait (a live event); 'lenient': waits parked at or before the event, or with no `since`; 'strict': only waits whose `since` is at or before the event (reply before park). */
export type SinceGate = 'none' | 'lenient' | 'strict'
export type Fate = 'delivered' | 'busy' | 'none'
export interface Delivery {
  fate: Fate
  runId: string | null
}

/** A stored event as the drain reads it back. */
export function eventFromRow(row: any): { event: WorkflowEvent; id: string; createdAt: Date; attempts: number } {
  return {
    id: String(row.id),
    createdAt: new Date(row.created_at),
    attempts: Number(row.attempts ?? 0),
    event: { kind: row.kind, subjectType: row.subject_type, subjectId: row.subject_id ?? null, data: row.data ?? {}, dedupeKey: row.dedupe_key ?? undefined },
  }
}

/** Stores the event; 'duplicate' when its dedupe key was seen; null when the inbox is unavailable (delivery then goes ahead without it). */
async function store(event: WorkflowEvent, now: Date): Promise<string | 'duplicate' | null> {
  try {
    const r = await outreachPool().query(
      `INSERT INTO workflow_events (kind, subject_type, subject_id, data, dedupe_key, status, attempts, next_attempt_at, created_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, 'pending', 0, $6, $7) ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING RETURNING id`,
      [event.kind, event.subjectType, event.subjectId ?? null, JSON.stringify(event.data ?? {}), event.dedupeKey ?? null, new Date(now.getTime() + INBOX_RETRY_MS), now]
    )
    const id = r.rows?.[0]?.id
    if (id != null) return String(id)
    return event.dedupeKey ? 'duplicate' : null
  } catch (e) {
    log('event not stored', e)
    return null
  }
}

/**
 * Kinds every matching wait hears: the call node and a mid-call wait of the same run both need the end of the call; each wait
 * decides whether a failed message is its own. Any other kind wakes one wait.
 */
const FAN_OUT = new Set<string>(['call.event', 'call.ended', 'contact.stopped', 'message.failed'])

type Hit = { run: WorkflowRunRow; leased: boolean; branchId: string | null }

/** The hit as it stands now, or null when that frame no longer waits on the same node (an earlier delivery moved it). */
async function refresh(h: Hit, now: Date): Promise<Hit | null> {
  const nodeId = h.run.wait?.nodeId
  const r = await outreachPool().query(
    h.branchId
      ? `SELECT r.*, b.wait AS branch_wait FROM workflow_run_branches b JOIN workflow_runs r ON r.id = b.run_id WHERE b.id = $2 AND r.id = $1 AND b.status = 'waiting' AND r.status IN ('running', 'waiting')`
      : `SELECT * FROM workflow_runs WHERE id = $1 AND status = 'waiting'`,
    h.branchId ? [h.run.id, h.branchId] : [h.run.id]
  )
  const row = r.rows?.[0]
  if (!row) return null
  const run = toRun(h.branchId ? { ...row, wait: row.branch_wait } : row) as WorkflowRunRow
  if (!nodeId || run.wait?.nodeId !== nodeId) return null
  return { run, leased: !!row.lease_until && new Date(row.lease_until).getTime() > now.getTime(), branchId: h.branchId }
}

/** Resumes one waiting frame with the event. */
async function handOver(found: Hit, event: WorkflowEvent): Promise<Fate> {
  const hit = found.run
  const nodeId = hit.wait?.nodeId ?? null
  const res = await resumeFor(hit, event)
  if (!res) return 'none'
  const keep = isKeepWaiting(res)
  await logRunEvent(hit.id, hit.workflow_id, { kind: 'event', message: `Event in: ${event.kind}${keep ? ' (still waiting)' : ''}`, data: event.data ?? null, nodeId }).catch(() => {})
  const done = keep ? await keepWaiting(hit.id, res, nodeId, found.branchId) : !!(await advanceRun(hit.id, res, nodeId, found.branchId))
  return done ? 'delivered' : 'busy'
}

/** Finds the run waiting for the event (one that claims it, else the newest; every one for FAN_OUT kinds) and hands it over through advanceRun. Never claims a run itself. */
export async function deliverEvent(event: WorkflowEvent, o: { createdAt: Date; gate: SinceGate; now: Date; first?: boolean }): Promise<Delivery> {
  if (!SUBJECT_TYPES.includes(event.subjectType) || (event.subjectType !== 'none' && !event.subjectId)) return { fate: 'none', runId: null }
  // A no-subject event reaches no-subject runs and, by the run ids it carries, the parent run waiting on that child whatever its subject.
  const none = event.subjectType === 'none'
  const all = FAN_OUT.has(event.kind)
  const runIds = [typeof event.data?.runId === 'string' ? event.data.runId : null, typeof event.data?.parentRunId === 'string' ? event.data.parentRunId : null]
  const r = await outreachPool().query(
    none
      ? `SELECT * FROM workflow_runs WHERE ((subject_type = 'none' AND subject_id IS NULL) OR wait->'match'->>'runId' = $2::text OR wait->'match'->>'parentRunId' = $3::text) AND status = 'waiting' AND (wait->>'event' = $1 OR wait->'events' @> to_jsonb($1::text)) ORDER BY updated_at DESC`
      : `SELECT * FROM workflow_runs WHERE subject_type = '${event.subjectType}' AND subject_id IS NOT DISTINCT FROM $1::text AND status = 'waiting' AND (wait->>'event' = $2 OR wait->'events' @> to_jsonb($2::text)) ORDER BY updated_at DESC`,
    none ? [event.kind, ...runIds] : [event.subjectId ?? null, event.kind]
  )
  const t = o.createdAt.getTime()
  const eligible = ({ run }: { run: WorkflowRunRow }) => {
    if (!matches(run.wait, event.data ?? {})) return false
    if (o.gate === 'none') return true
    const since = run.wait?.since ? new Date(run.wait.since).getTime() : NaN
    return Number.isNaN(since) ? o.gate === 'lenient' : since <= t
  }
  let hits = (r.rows ?? [])
    .map((row: any) => ({ run: toRun(row) as WorkflowRunRow, leased: !!row.lease_until && new Date(row.lease_until).getTime() > o.now.getTime(), branchId: null }))
    .filter(eligible) as Hit[]
  if (all || !hits.length) {
    // A run that forked waits per branch: the wait lives on the branch row.
    const b = await outreachPool().query(
      none
        ? `SELECT r.*, b.id AS branch_id, b.wait AS branch_wait FROM workflow_run_branches b JOIN workflow_runs r ON r.id = b.run_id
        WHERE ((r.subject_type = 'none' AND r.subject_id IS NULL) OR b.wait->'match'->>'runId' = $2::text OR b.wait->'match'->>'parentRunId' = $3::text) AND r.status IN ('running', 'waiting') AND b.status = 'waiting' AND b.wait IS NOT NULL
          AND (b.wait->>'event' = $1 OR b.wait->'events' @> to_jsonb($1::text)) ORDER BY r.updated_at DESC, b.created_at`
        : `SELECT r.*, b.id AS branch_id, b.wait AS branch_wait FROM workflow_run_branches b JOIN workflow_runs r ON r.id = b.run_id
        WHERE r.subject_type = '${event.subjectType}' AND r.subject_id IS NOT DISTINCT FROM $1::text AND r.status IN ('running', 'waiting') AND b.status = 'waiting' AND b.wait IS NOT NULL
          AND (b.wait->>'event' = $2 OR b.wait->'events' @> to_jsonb($2::text)) ORDER BY r.updated_at DESC, b.created_at`,
      none ? [event.kind, ...runIds] : [event.subjectId ?? null, event.kind]
    )
    hits = [
      ...hits,
      ...((b?.rows ?? [])
        .map((row: any) => ({ run: toRun({ ...row, wait: row.branch_wait }) as WorkflowRunRow, leased: !!row.lease_until && new Date(row.lease_until).getTime() > o.now.getTime(), branchId: String(row.branch_id) }))
        .filter(eligible) as Hit[]),
    ]
  }
  if (!hits.length) return { fate: 'none', runId: null }
  // One run hears it: a wait that claims it (an Ask step's tapped or typed option), else the newest.
  if (!all) hits = [...hits].sort((a, b) => claimOf(a.run.wait, event.data ?? {}) - claimOf(b.run.wait, event.data ?? {})).slice(0, 1)
  // All or nothing while a run is mid-advance: the inbox retries the whole event, so no wait hears it twice.
  const leased = hits.find(h => h.leased)
  if (leased) {
    if (o.first) await logRunEvent(leased.run.id, leased.run.workflow_id, { kind: 'event', message: `Event in: ${event.kind} (run busy, retried in 15 s)`, data: event.data ?? null, nodeId: leased.run.wait?.nodeId ?? null }).catch(() => {})
    return { fate: 'busy', runId: leased.run.id }
  }
  let delivered: string | null = null
  let busy: string | null = null
  for (const [i, h] of hits.entries()) {
    // After the first hand-over the rows read above may be stale.
    const now = i ? await refresh(h, new Date()) : h
    if (!now) continue
    if (now.leased) {
      busy ??= now.run.id
      continue
    }
    const fate = await handOver(now, event)
    if (fate === 'delivered') delivered ??= now.run.id
    else if (fate === 'busy') busy ??= now.run.id
  }
  if (delivered) {
    if (busy) log(`event ${event.kind} missed a busy wait on run ${busy}`)
    return { fate: 'delivered', runId: delivered }
  }
  return busy ? { fate: 'busy', runId: busy } : { fate: 'none', runId: null }
}

/** Records what became of a stored event. A final state is never overwritten by a later pass. */
export async function settleEvent(id: string, d: Delivery, now: Date): Promise<void> {
  const db = outreachPool()
  if (d.fate === 'delivered') {
    await db.query(`UPDATE workflow_events SET status = 'delivered', run_id = $2, delivered_at = $3 WHERE id = $1`, [id, d.runId, now])
  } else if (d.fate === 'busy') {
    await db.query(
      `UPDATE workflow_events SET status = CASE WHEN attempts + 1 >= $4 THEN 'expired' ELSE 'pending' END, attempts = attempts + 1, next_attempt_at = $3, run_id = COALESCE($2, run_id)
        WHERE id = $1 AND status IN ('pending', 'unmatched')`,
      [id, d.runId, new Date(now.getTime() + INBOX_RETRY_MS), INBOX_MAX_ATTEMPTS]
    )
  } else {
    await db.query(
      `UPDATE workflow_events SET status = 'unmatched', attempts = attempts + 1, next_attempt_at = created_at + make_interval(secs => $2) WHERE id = $1 AND status IN ('pending', 'unmatched')`,
      [id, INBOX_UNMATCHED_MS / 1000]
    )
  }
}

/**
 * Stores the event, then resumes the run waiting for it on this subject (any type; the newest wait when several match). A
 * run that is mid-advance keeps the event pending for drainInbox; no waiting run keeps it unmatched for a run that parks a
 * moment later. A repeated `dedupeKey` is a no-op. Never throws; callers use `void emitWorkflowEvent(...)` or look at `resumed`.
 */
export async function emitWorkflowEvent(event: WorkflowEvent): Promise<{ resumed: number }> {
  try {
    const now = new Date()
    const id = await store(event, now)
    if (id === 'duplicate') return { resumed: 0 }
    const d = await deliverEvent(event, { createdAt: now, gate: 'none', now, first: true })
    if (id) await settleEvent(id, d, now).catch(e => log('event state not saved', e))
    // The advance may have parked the run on a wait that a stored event already satisfies.
    if (d.fate === 'delivered') await drainInbox(new Date(), 5_000).catch(() => {})
    return { resumed: d.fate === 'delivered' ? 1 : 0 }
  } catch (e) {
    log('event not delivered', e)
    return { resumed: 0 }
  }
}

/** A ring-back replaces the call a step waits on: the run stays parked, now for the new call (via the inbox when the run is busy). Never throws. */
export async function followRingBack(contactId: string, fromCallId: string, toCallId: string): Promise<void> {
  try {
    const r = await outreachPool().query(
      `SELECT * FROM workflow_runs WHERE subject_type = 'contact' AND subject_id = $1 AND status = 'waiting' AND wait->>'event' = 'call.ended' AND wait->'match'->>'callId' = $2`,
      [contactId, fromCallId]
    )
    // A run that forked waits per branch.
    const b = await outreachPool().query(
      `SELECT r.*, b.id AS branch_id, b.wait AS branch_wait FROM workflow_run_branches b JOIN workflow_runs r ON r.id = b.run_id
        WHERE r.subject_type = 'contact' AND r.subject_id = $1 AND r.status IN ('running', 'waiting') AND b.status = 'waiting' AND b.wait->>'event' = 'call.ended' AND b.wait->'match'->>'callId' = $2`,
      [contactId, fromCallId]
    )
    for (const row of [...(r.rows ?? []), ...(b.rows ?? [])]) {
      const run = toRun(row.branch_id ? { ...row, wait: row.branch_wait } : row)
      const moved = await keepWaiting(run.id, { keepWaiting: true, match: { ...run.wait?.match, callId: toCallId }, progress: { callId: toCallId } }, run.wait?.nodeId ?? null, row.branch_id ?? null)
      // The run holds its lease: the inbox keeps trying, and the call node moves its wait when the event reaches it.
      if (!moved) await emitWorkflowEvent({ kind: 'call.ringback', subjectType: 'contact', subjectId: contactId, data: { callId: fromCallId, toCallId }, dedupeKey: `ringback:${fromCallId}:${toCallId}` })
    }
  } catch (e) {
    log('ring-back not followed', e)
  }
}

/** site.ready / site.published for the contact's Showcase site (build and publish know the contact, not the site). */
export async function emitSiteEvent(contactId: string, kind: 'site.ready' | 'site.published', extra: Record<string, unknown> = {}, dedupeKey?: string): Promise<{ resumed: number }> {
  try {
    const r = await outreachPool().query(`SELECT showcase_site_id FROM outreach_contacts WHERE id = $1`, [contactId])
    return await emitWorkflowEvent({ kind, subjectType: 'contact', subjectId: contactId, data: { siteId: r.rows?.[0]?.showcase_site_id ?? null, ...extra }, ...(dedupeKey ? { dedupeKey } : {}) })
  } catch (e) {
    log('site event not delivered', e)
    return { resumed: 0 }
  }
}

/**
 * The contact an inbound WhatsApp may belong to because a workflow waits on its reply, for numbers the outreach router
 * would not otherwise claim (a lead that never became engaged, a shopper with no job). Null when none waits.
 */
export async function findWaitingContactByPhone(phone: string): Promise<OutreachContact | null> {
  try {
    const e164 = normalizePhone(phone)
    if (!e164) return null
    const r = await outreachPool().query(
      `SELECT c.* FROM outreach_contacts c JOIN workflow_runs w ON w.subject_type = 'contact' AND w.subject_id = c.id::text
        WHERE c.phone = $1 AND ((w.status = 'waiting' AND (w.wait->>'event' = 'whatsapp.reply' OR w.wait->'events' @> '"whatsapp.reply"'::jsonb))
          OR (w.status IN ('running', 'waiting') AND EXISTS (SELECT 1 FROM workflow_run_branches b WHERE b.run_id = w.id AND b.status = 'waiting' AND (b.wait->>'event' = 'whatsapp.reply' OR b.wait->'events' @> '"whatsapp.reply"'::jsonb))))
        ORDER BY w.updated_at DESC LIMIT 1`,
      [e164]
    )
    return r.rows[0] ?? null
  } catch (e) {
    log('waiting contact lookup failed', e)
    return null
  }
}
