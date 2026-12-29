import { randomUUID } from 'crypto'
import { maskPhone } from './agent/guards'
import { SHOWCASE_PROGRAM } from './agent/jobs'
import { outreachPool } from './db'
import { recordEvent } from './events'
import { normalizePhone } from './phone'
import { getProgramState } from './program-state'
import { asLanguage, LINES } from './prompt'
import { mayReach } from './reach'
import { readVoiceSettings } from './session'
import type { OutreachContact, OutreachLanguage } from './types'
import type { CallLink } from './workflows/call-log'
import { upsertRecipient } from './workflows/recipient'

// Inbound phone calls (infra/docs/plans/WORKFLOW_CALL_AGENT_TOOLS.md, "Inbound calls and workflow routing"). voice-service asks
// here when a call comes in; a workflow binds it with a call.answer node within BIND_WAIT_MS, else the caller hears a
// sorry line in their language (LINES.missed) and staff get a bell to call back.

const ACTOR = 'outreach:inbound'
export const BIND_WAIT_MS = 4000
const POLL_MS = 200
/** How far back an outbound call counts as the one the caller is returning. */
export const LAST_CALL_DAYS = 7
/** An unended call older than this is stale, not live. */
const LIVE_CALL_HOURS = 2
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PROVIDERS = new Set(['twilio', 'exotel'])

export interface InboundCallRequest {
  provider: string
  providerCallId: string
  from: string
  to: string
}

/** `language`: what the caller speaks, for the line said here or, once connected, for the apology if the call fails. */
export type InboundAnswer =
  | { action: 'connect'; callId: string; language: OutreachLanguage }
  | { action: 'reject'; reason: string; say: string; language: OutreachLanguage; callId?: string }

/** The latest outbound workflow call to this number: the call a caller is most likely returning. */
export interface LastCall {
  callId: string
  at: string
  answered: boolean
  status: string | null
  outcome: string | null
  runId: string
  nodeId: string | null
  workflowId: string
  workflowName: string
  /** The callable workflow the dialling node names for a call-back (call.place `callbackWorkflowId`), else null. */
  callbackWorkflowId: string | null
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export function parseInboundRequest(body: unknown): InboundCallRequest | null {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const provider = text(b.provider).toLowerCase()
  const providerCallId = text(b.providerCallId).slice(0, 128)
  const from = text(b.from).slice(0, 32)
  const to = text(b.to).slice(0, 32)
  if (!PROVIDERS.has(provider) || !providerCallId || !from) return null
  return { provider, providerCallId, from, to }
}

export async function lastOutboundCall(phone: string, now: Date = new Date()): Promise<{ contactId: string; call: LastCall } | null> {
  const r = await outreachPool().query(
    `SELECT oc.id, oc.contact_id, oc.created_at, oc.status, oc.outcome, oc.answered_at, oc.workflow_node_id, r.id AS run_id, r.workflow_id, w.name AS workflow_name, v.graph
       FROM outreach_calls oc
       JOIN outreach_contacts c ON c.id = oc.contact_id
       JOIN workflow_runs r ON r.id = oc.workflow_run_id
       JOIN workflows w ON w.id = r.workflow_id
       LEFT JOIN workflow_versions v ON v.id = r.version_id
      WHERE c.phone = $1 AND oc.direction = 'outbound' AND oc.created_at >= $2
      ORDER BY oc.created_at DESC LIMIT 1`,
    [phone, new Date(now.getTime() - LAST_CALL_DAYS * 86_400_000)]
  )
  const row = r.rows[0]
  if (!row) return null
  const node = ((row.graph?.nodes ?? []) as { id: string; config?: Record<string, unknown> }[]).find(n => n.id === row.workflow_node_id)
  const callback = text(node?.config?.callbackWorkflowId)
  return {
    contactId: row.contact_id,
    call: {
      callId: row.id,
      at: new Date(row.created_at).toISOString(),
      answered: !!row.answered_at,
      status: row.status ?? null,
      outcome: row.outcome ?? null,
      runId: row.run_id,
      nodeId: row.workflow_node_id ?? null,
      workflowId: row.workflow_id,
      workflowName: row.workflow_name ?? '',
      callbackWorkflowId: UUID.test(callback) ? callback : null,
    },
  }
}

/** The caller's ledger row: the contact the last workflow call reached, else any row with the number, else a new one. */
async function callerContact(phone: string, last: { contactId: string } | null): Promise<{ contact: OutreachContact; known: boolean }> {
  const pool = outreachPool()
  if (last) {
    const r = await pool.query(`SELECT * FROM outreach_contacts WHERE id = $1`, [last.contactId])
    if (r.rows[0]) return { contact: r.rows[0], known: true }
  }
  const any = await pool.query(`SELECT * FROM outreach_contacts WHERE phone = $1 ORDER BY updated_at DESC NULLS LAST LIMIT 1`, [phone])
  if (any.rows[0]) return { contact: any.rows[0], known: true }
  return { contact: await upsertRecipient(phone), known: false }
}

/** What trigger.call and a waiting run see. The caller's number is masked; the run's subject is the contact. */
export function inboundTriggerData(callId: string, req: InboundCallRequest, contact: OutreachContact, known: boolean, last: LastCall | null): Record<string, unknown> {
  return {
    callId,
    from: maskPhone(contact.phone),
    to: maskPhone(req.to),
    provider: req.provider,
    contact: { id: contact.id, known, name: contact.owner_name ?? null, business: contact.business_name === contact.phone ? null : contact.business_name ?? null, language: contact.language ?? null, kind: contact.kind },
    lastCall: last,
  }
}

function reject(reason: string, callId?: string, spoken?: string | null): InboundAnswer {
  const language = asLanguage(spoken)
  return { action: 'reject', reason, say: LINES[language].missed, language, ...(callId ? { callId } : {}) }
}

const connect = (callId: string, spoken?: string | null): InboundAnswer => ({ action: 'connect', callId, language: asLanguage(spoken) })

async function boundRun(callId: string): Promise<string | null> {
  const r = await outreachPool().query(`SELECT workflow_run_id FROM outreach_calls WHERE id = $1`, [callId])
  return r.rows[0]?.workflow_run_id ?? null
}

/** Waits until a run binds the call, the routing work settles without one, or the window closes. */
async function waitForBinding(callId: string, work: Promise<unknown>, ms: number): Promise<boolean> {
  let settled = false
  work.then(() => (settled = true), () => (settled = true))
  const until = Date.now() + ms
  for (;;) {
    if (await boundRun(callId)) return true
    if (settled || Date.now() >= until) return !!(await boundRun(callId))
    await sleep(POLL_MS)
  }
}

/** A waiting run of the caller takes the call first (call.incoming); trigger.call workflows start only when none does. */
async function routeCall(contact: OutreachContact, callId: string, data: Record<string, unknown>, to: string): Promise<void> {
  const { emitWorkflowEvent } = await import('./workflows/engine')
  const r = await emitWorkflowEvent({ kind: 'call.incoming', subjectType: 'contact', subjectId: contact.id, data, dedupeKey: `call:${callId}:incoming` })
  if (r.resumed > 0) return
  const { startCallTriggeredRuns } = await import('./workflows/nodes/inbound')
  await startCallTriggeredRuns(contact, data, to)
}

/** Closes an unbound call; false when a run bound it after all (then it is connected). */
async function missed(callId: string, contact: OutreachContact, reason: string): Promise<boolean> {
  const r = await outreachPool()
    .query(`UPDATE outreach_calls SET status = 'completed', outcome = 'callback', ended_at = now(), duration_s = 0, error = $2 WHERE id = $1 AND workflow_run_id IS NULL RETURNING id`, [callId, reason])
    .catch(() => null)
  if (r && !r.rows[0]) return false
  await recordEvent(contact.id, 'inbound_call_missed', { callId, actor: ACTOR, data: { reason } }).catch(() => {})
  try {
    const { createAdminNotification } = await import('@/lib/shared/admin-notify')
    await createAdminNotification({
      type: 'outreach_inbound_missed',
      category: 'support',
      title: `Missed call from ${maskPhone(contact.phone)}`,
      message: 'No workflow answered this incoming call. The caller was told we will call back.',
      link: `/outreach/calls/${callId}`,
      entityType: 'outreach_call',
      entityId: callId,
      severity: 'warning',
    })
  } catch {}
  return true
}

/**
 * One incoming call: the caller's contact, an inbound outreach_calls row, then routing. Answers `connect` once a run's
 * call.answer has bound the call (voice-service then opens the media stream and asks for the session as for any call),
 * else `reject` with the line to say. A provider's retry of the same call gets the same answer.
 */
export async function handleInboundCall(req: InboundCallRequest, now: Date = new Date()): Promise<InboundAnswer> {
  const pool = outreachPool()
  const dup = await pool.query(`SELECT id, workflow_run_id, language FROM outreach_calls WHERE provider_call_id = $1`, [req.providerCallId])
  const seen = dup.rows[0]
  if (seen) return seen.workflow_run_id ? connect(seen.id, seen.language) : reject('not_answered', seen.id, seen.language)

  const phone = normalizePhone(req.from)
  if (!phone) return reject('unsupported_number')
  const state = await getProgramState(SHOWCASE_PROGRAM).catch(() => null)
  if (!state || !mayReach(state, phone)) return reject('program_disabled')
  // Twilio is for tests only: a call through it, or while it is the provider, must come from a test number.
  const { provider } = await readVoiceSettings()
  if ((req.provider === 'twilio' || provider === 'twilio_test') && !(state.test_numbers ?? []).includes(phone)) return reject('not_test_number')

  const last = await lastOutboundCall(phone, now)
  const { contact, known } = await callerContact(phone, last)
  const live = await pool.query(`SELECT 1 FROM outreach_calls WHERE contact_id = $1 AND ended_at IS NULL AND created_at >= $2 LIMIT 1`, [
    contact.id,
    new Date(now.getTime() - LIVE_CALL_HOURS * 3600_000),
  ])
  if (live.rows.length) return reject('call_in_progress', undefined, contact.language)

  const callId = randomUUID()
  const ins = await pool.query(
    `INSERT INTO outreach_calls (id, contact_id, provider, provider_call_id, language, status, direction, started_at)
     VALUES ($1, $2, $3, $4, $5, 'ringing', 'inbound', $6) ON CONFLICT (provider_call_id) DO NOTHING RETURNING id`,
    [callId, contact.id, req.provider, req.providerCallId, contact.language ?? null, now]
  )
  if (!ins.rows[0]) return handleInboundCall(req, now)
  await recordEvent(contact.id, 'inbound_call', { callId, actor: ACTOR, data: { provider: req.provider, returning: last?.call.callId ?? null } }).catch(() => {})

  const data = inboundTriggerData(callId, req, contact, known, last?.call ?? null)
  const work = routeCall(contact, callId, data, req.to).catch(e => console.error('[outreach] inbound routing failed:', (e as Error)?.message))
  if (await waitForBinding(callId, work, BIND_WAIT_MS)) return connect(callId, contact.language)
  if (!(await missed(callId, contact, 'no_workflow'))) return connect(callId, contact.language)
  return reject('no_workflow', callId, contact.language)
}

/** The inbound call a call.answer node may take: this contact's, not ended. */
export async function inboundCallOf(callId: string): Promise<{ contactId: string; ended: boolean; runId: string | null } | null> {
  if (!UUID.test(callId)) return null
  const r = await outreachPool().query(`SELECT contact_id, ended_at, workflow_run_id FROM outreach_calls WHERE id = $1 AND direction = 'inbound'`, [callId])
  const row = r.rows[0]
  return row ? { contactId: row.contact_id, ended: !!row.ended_at, runId: row.workflow_run_id ?? null } : null
}

/** Binds the call to the node's step; false when it ended or another run took it first. */
export async function claimInboundCall(callId: string, contactId: string, link: CallLink): Promise<boolean> {
  const r = await outreachPool().query(
    `UPDATE outreach_calls SET workflow_run_id = $3, workflow_node_id = $4, workflow_seq = $5
      WHERE id = $1 AND contact_id = $2 AND direction = 'inbound' AND ended_at IS NULL AND (workflow_run_id IS NULL OR workflow_run_id = $3)
      RETURNING id`,
    [callId, contactId, link.runId, link.nodeId, link.seq]
  )
  return !!r.rows[0]
}
