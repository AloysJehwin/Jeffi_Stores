import { outreachPool, type Queryable } from '../db'
import { recordEvent } from '../events'
import { unlessSaid } from '../lead-facts'
import { InvalidTransitionError, transition } from '../state'
import { isSuppressed } from '../suppress'
import type { OutreachContact } from '../types'
import { agentFinished } from './finished'
import * as runs from './runs'
import { coerceInputs } from './skill/inputs'
import { getAgent } from './skill/store'
import { resolveRefs } from './store/refs'
import { askTheTeam, wantsCall } from './tools/team'
import { PROGRAM_OF, REF_TYPES, type AgentAudience, type AgentRunRow, type JobContext, type JobRow, type JobSource, type JobStatus } from './types'

// Jobs (infra/docs/plans/OUTREACH_AGENTS.md §1): one task for one person. This file creates them, lists them and moves them
// through their life; the scheduler that starts them is runtime.ts runDueJobs. Plain SQL over outreach_jobs.

export class JobError extends Error {
  constructor(message: string, public status = 400) {
    super(message)
    this.name = 'JobError'
  }
}

const TERMINAL: readonly JobStatus[] = ['completed', 'failed', 'cancelled']
/** A job in one of these holds its phone: no other job for that number starts. */
export const LIVE_JOB_STATUSES: readonly JobStatus[] = ['active', 'waiting']
const FINISHABLE = `('queued', 'active', 'waiting', 'handed_off')`
const PAGE_SIZE = 50

/** The registered outreach program: its window, caps, enabled switch and test numbers govern every agent. */
export const SHOWCASE_PROGRAM = 'showcase-offer'

/** The contact program a job's person belongs to. Shopper contacts are their own program; leads stay in the registered Showcase program. */
export const contactProgram = (audience: AgentAudience): string => (audience === 'shopper' || audience === 'owner' ? PROGRAM_OF[audience] : SHOWCASE_PROGRAM)

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v))
const isoOrNull = (v: unknown): string | null => (v == null ? null : iso(v))

export function toJob(r: any): JobRow {
  return { ...r, due_at: iso(r.due_at), created_at: iso(r.created_at), updated_at: iso(r.updated_at), ended_at: isoOrNull(r.ended_at), inputs: r.inputs ?? {}, refs: r.refs ?? {}, context: r.context ?? {} }
}

export async function getJobById(id: string): Promise<JobRow | null> {
  const r = await outreachPool().query(`SELECT * FROM outreach_jobs WHERE id = $1`, [id])
  return r.rows[0] ? toJob(r.rows[0]) : null
}

// ---- creation ----

export interface CreateJobInput {
  skillId: string
  inputs: Record<string, unknown>
  source: JobSource
  /** Defaults to the value of the input named by meta.trigger.dedupe; none for a test job. */
  sourceRef?: string | null
  dueAt?: Date
  actor: { id: string | null; label: string }
  /** The number to reach. Given, the agent needs no role: contact input and the owner lookup is skipped. */
  phone?: string
  /** An existing contact to use (the workflow's recipient): no upsert, no owner lookup. */
  contactId?: string
  /** What the workflow tells the agent about this task (stored on the job). */
  context?: JobContext
}

export interface CreateJobResult {
  job: JobRow | null
  created: boolean
  errors: string[]
}

const refresh = (errors: string[]): CreateJobResult => ({ job: null, created: false, errors })

/** Upserts the person on (program, phone); a shopper has no business name. */
async function upsertContact(program: string, audience: AgentAudience, phone: string, name: string | null, language: string | null): Promise<OutreachContact> {
  const r = await outreachPool().query(
    `INSERT INTO outreach_contacts (program, phone, business_name, kind, owner_name, language, source, status)
     VALUES ($1, $2, $3, $4, $5, $6, 'agent_job', 'queued')
     ON CONFLICT (program, phone) DO UPDATE SET
       owner_name = ${unlessSaid('outreach_contacts', 'owner_name', 'ownerName', 'COALESCE(EXCLUDED.owner_name, outreach_contacts.owner_name)')},
       language = ${unlessSaid('outreach_contacts', 'language', 'language', 'COALESCE(EXCLUDED.language, outreach_contacts.language)')},
       updated_at = now()
     RETURNING *`,
    [program, phone, audience === 'lead' ? name ?? phone : null, audience, name, language]
  )
  return r.rows[0]
}

/**
 * A validated job for an agent: inputs coerced against its current version, the contact upserted, references resolved
 * (one that does not resolve is an error: no job), deduped on (skill_id, source_ref). An agent that is not active only
 * takes test jobs.
 */
export async function createJob(input: CreateJobInput): Promise<CreateJobResult> {
  const agent = await getAgent(input.skillId)
  if (!agent) return refresh(['Agent not found'])
  if (agent.archived) return refresh(['This agent is archived'])
  if (agent.status !== 'active' && input.source !== 'test') return refresh([`This agent is ${agent.status}; activate it before adding jobs`])
  const { resolved } = agent
  const { meta } = resolved.skill

  const { inputs, errors } = coerceInputs(meta.inputs, input.inputs ?? {})
  const entries = Object.entries(meta.inputs)
  const explicit = !!(input.phone || input.contactId)
  const phoneKey = entries.find(([, s]) => s.role === 'contact')?.[0]
  if (!phoneKey && !explicit) return refresh(['This agent has no input with role: contact, so a job has nobody to reach'])
  if (errors.length) return refresh(errors)
  let given: OutreachContact | null = null
  if (input.contactId) {
    given = (await outreachPool().query(`SELECT * FROM outreach_contacts WHERE id = $1`, [input.contactId])).rows[0] ?? null
    if (!given) return refresh(['Contact not found'])
  }
  const phone = given?.phone ?? input.phone ?? (inputs[phoneKey!] as string | undefined)
  if (!phone) return refresh([`${phoneKey} is required`])
  const key = (role: 'name' | 'language') => entries.find(([, s]) => s.role === role)?.[0]
  const name = (key('name') ? (inputs[key('name')!] as string | undefined) : undefined) ?? null
  const language = (key('language') ? (inputs[key('language')!] as string | undefined) : undefined) ?? null

  if (await isSuppressed(phone)) return refresh(['This number is on the suppression list'])
  let refs = {}
  if (entries.some(([, s]) => REF_TYPES.includes(s.type))) {
    const r = await resolveRefs(inputs, meta.inputs, phone)
    if (r.errors.length) return refresh(r.errors)
    refs = r.refs
  }

  let contact: OutreachContact
  if (given) contact = given
  else if (input.phone) contact = await upsertContact(contactProgram(meta.audience), meta.audience, phone, name, language)
  else if (meta.audience === 'owner') {
    // An owner job is about one store: the `tenant` (slug or id) input, else the store the number's contact is already about.
    const { resolveOwnerContact, OWNER_REFUSAL_TEXT } = await import('../owners/contacts')
    const known = await outreachPool().query(`SELECT tenant_id FROM outreach_contacts WHERE program = $1 AND phone = $2`, [PROGRAM_OF.owner, phone])
    const r = await resolveOwnerContact({ tenant: inputs.tenant ?? inputs.tenant_slug ?? inputs.tenant_id ?? known.rows[0]?.tenant_id, owner: inputs.owner ?? inputs.owner_email, phone })
    if (!r.ok) return refresh([OWNER_REFUSAL_TEXT[r.reason]])
    contact = r.contact
  } else contact = await upsertContact(contactProgram(meta.audience), meta.audience, phone, name, language)
  if (contact.opted_out_at || contact.status === 'opted_out' || contact.status === 'suppressed') return refresh(['This person has opted out'])

  const dedupeValue = meta.trigger.dedupe ? inputs[meta.trigger.dedupe] : undefined
  const sourceRef = input.sourceRef !== undefined ? input.sourceRef : input.source === 'test' || dedupeValue == null ? null : String(dedupeValue)
  const pool = outreachPool()
  const ins = await pool.query(
    `INSERT INTO outreach_jobs (skill_id, skill_version_id, contact_id, inputs, refs, context, source, source_ref, due_at, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9, now()), $10)
     ON CONFLICT (skill_id, source_ref) WHERE source_ref IS NOT NULL DO NOTHING
     RETURNING *`,
    [input.skillId, resolved.versionId, contact.id, JSON.stringify(inputs), JSON.stringify(refs), JSON.stringify(input.context ?? {}), input.source, sourceRef, input.dueAt ?? null, input.actor.id ?? input.actor.label]
  )
  if (ins.rows[0]) {
    const job = toJob(ins.rows[0])
    await recordEvent(contact.id, 'job_created', { actor: input.actor.label, data: { jobId: job.id, skillId: job.skill_id, source: job.source, sourceRef } })
    return { job, created: true, errors: [] }
  }
  const existing = await pool.query(`SELECT * FROM outreach_jobs WHERE skill_id = $1 AND source_ref = $2`, [input.skillId, sourceRef])
  return { job: existing.rows[0] ? toJob(existing.rows[0]) : null, created: false, errors: [] }
}

// ---- reading ----

export interface JobListRow {
  id: string
  status: JobStatus
  outcome: string | null
  source: string
  source_ref: string | null
  due_at: string
  created_at: string
  ended_at: string | null
  contact: { id: string; name: string | null; phone_last4: string }
  inputs: Record<string, unknown>
}

/** The agent's jobs, newest first; the inputs' phone numbers are masked to the last four digits. */
export async function listJobs(skillId: string, f: { status?: string; outcome?: string; page?: number } = {}): Promise<{ rows: JobListRow[]; total: number; page: number; pageSize: number }> {
  const where = ['j.skill_id = $1']
  const params: unknown[] = [skillId]
  if (f.status) {
    params.push(f.status)
    where.push(`j.status = $${params.length}`)
  }
  if (f.outcome) {
    params.push(f.outcome)
    where.push(`j.outcome = $${params.length}`)
  }
  const page = Math.max(f.page ?? 1, 1)
  const w = where.join(' AND ')
  const pool = outreachPool()
  const [rows, count] = await Promise.all([
    pool.query(
      `SELECT j.*, c.owner_name, c.business_name, c.phone FROM outreach_jobs j JOIN outreach_contacts c ON c.id = j.contact_id
        WHERE ${w} ORDER BY j.created_at DESC, j.id LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`,
      params
    ),
    pool.query(`SELECT count(*)::int AS n FROM outreach_jobs j WHERE ${w}`, params),
  ])
  return {
    rows: rows.rows.map((r: any) => ({
      id: r.id,
      status: r.status,
      outcome: r.outcome ?? null,
      source: r.source,
      source_ref: r.source_ref ?? null,
      due_at: iso(r.due_at),
      created_at: iso(r.created_at),
      ended_at: isoOrNull(r.ended_at),
      contact: { id: r.contact_id, name: r.owner_name ?? r.business_name ?? null, phone_last4: String(r.phone ?? '').replace(/\D/g, '').slice(-4) },
      inputs: maskInputs(r.inputs ?? {}),
    })),
    total: count.rows[0]?.n ?? 0,
    page,
    pageSize: PAGE_SIZE,
  }
}

const PHONE_LIKE = /^\+?\d{10,14}$/

function maskInputs(inputs: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, typeof v === 'string' && PHONE_LIKE.test(v) ? `••••${v.slice(-4)}` : v]))
}

export interface JobDetail {
  job: JobRow
  contact: Pick<OutreachContact, 'id' | 'program' | 'phone' | 'owner_name' | 'business_name' | 'language' | 'status' | 'consent_whatsapp_at' | 'opted_out_at' | 'dnd_status' | 'handoff_at' | 'handoff_reason'> & { kind: string }
  run: AgentRunRow | null
  calls: Record<string, unknown>[]
  messages: Record<string, unknown>[]
  toolCalls: Record<string, unknown>[]
}

/** The job with its contact, latest run, the calls and messages since the job began, and the run's tool calls. */
export async function getJobDetail(id: string): Promise<JobDetail | null> {
  const job = await getJobById(id)
  if (!job) return null
  const pool = outreachPool()
  const [c, run, runIds] = await Promise.all([
    pool.query(
      `SELECT id, program, kind, phone, owner_name, business_name, language, status, consent_whatsapp_at, opted_out_at, dnd_status, handoff_at, handoff_reason FROM outreach_contacts WHERE id = $1`,
      [job.contact_id]
    ),
    runs.getJobRun(id),
    pool.query(`SELECT id, started_at FROM outreach_agent_runs WHERE job_id = $1 ORDER BY started_at`, [id]),
  ])
  if (!c.rows[0]) return null
  const ids = (runIds.rows as { id: string; started_at: Date }[]).map(r => r.id)
  const since = runIds.rows[0]?.started_at ?? job.created_at
  const until = job.ended_at ?? new Date()
  const [calls, messages, events] = await Promise.all([
    pool.query(
      `SELECT id, status, outcome, language, started_at, answered_at, ended_at, duration_s, summary, (recording_key IS NOT NULL) AS has_recording, created_at
         FROM outreach_calls WHERE contact_id = $1 AND created_at >= $2 AND created_at <= $3 ORDER BY created_at`,
      [job.contact_id, since, until]
    ),
    pool.query(
      `SELECT id, direction, template_slug, body, status, created_at FROM outreach_messages WHERE contact_id = $1 AND created_at >= $2 AND created_at <= $3 ORDER BY created_at`,
      [job.contact_id, since, until]
    ),
    ids.length
      ? pool.query(`SELECT id, call_id, data, actor, created_at FROM outreach_events WHERE contact_id = $1 AND kind = 'tool_call' AND data->>'runId' = ANY($2) ORDER BY id`, [job.contact_id, ids])
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
  ])
  return { job, contact: c.rows[0], run, calls: calls.rows, messages: messages.rows, toolCalls: events.rows }
}

// ---- lifecycle ----

export interface PhoneHolder {
  kind: 'job' | 'agent_run'
  id: string
  status: string
  /** The run's skill. */
  what: string | null
  since: string
}

/** What keeps this phone busy: another live job, or a run open for a different job. Null when free. */
export async function phoneHolder(phone: string, exceptJobId: string, db: Queryable = outreachPool()): Promise<PhoneHolder | null> {
  const r = await db.query(
    `SELECT 'job' AS kind, j.id, j.status, NULL::text AS what, j.created_at AS since FROM outreach_jobs j JOIN outreach_contacts c ON c.id = j.contact_id WHERE c.phone = $1 AND j.id <> $2 AND j.status = ANY($3)
     UNION ALL
     SELECT 'agent_run', r.id, r.status, r.skill_ref, r.started_at FROM outreach_agent_runs r JOIN outreach_contacts c ON c.id = r.contact_id WHERE c.phone = $1 AND r.status IN ('active', 'handed_off') AND r.job_id IS DISTINCT FROM $2
     LIMIT 1`,
    [phone, exceptJobId, LIVE_JOB_STATUSES]
  )
  const h = r.rows[0]
  return h ? { ...h, since: new Date(h.since).toISOString() } : null
}

export const phoneBusy = async (phone: string, exceptJobId: string, db: Queryable = outreachPool()): Promise<boolean> => !!(await phoneHolder(phone, exceptJobId, db))

/** Ends the job's open run, drops its pending tasks (a non-workflow job: the contact's) and frees a shopper contact for the next job. */
async function endJobRun(job: JobRow, runStatus: 'completed' | 'stopped', reason: string, now: Date): Promise<void> {
  const pool = outreachPool()
  await pool.query(`UPDATE outreach_agent_runs SET status = $2, updated_at = $3, ended_at = $3 WHERE job_id = $1 AND status IN ('active', 'handed_off')`, [job.id, runStatus, now])
  // A workflow's job owns only its own tasks: a callback another job booked for the contact stays.
  if (job.source_ref?.startsWith('workflow:')) await runs.cancelJobTasks(job.id, reason)
  else await runs.cancelTasks(job.contact_id, reason)
  const c = await pool.query(`SELECT kind, status FROM outreach_contacts WHERE id = $1`, [job.contact_id])
  if ((c.rows[0]?.kind === 'shopper' || c.rows[0]?.kind === 'owner') && ['interested', 'calling'].includes(c.rows[0].status)) {
    await transition({ id: job.contact_id }, 'queued', { actor: 'outreach:jobs', data: { reason: 'job_ended', jobId: job.id } }).catch(e => {
      if (!(e instanceof InvalidTransitionError)) throw e
    })
  }
}

/** Moves an open job to a terminal status. Null when it was already finished. */
async function finish(id: string, status: 'completed' | 'failed' | 'cancelled', outcome: string | null, result: Record<string, unknown> | null, actor: string, now: Date): Promise<JobRow | null> {
  const r = await outreachPool().query(
    `UPDATE outreach_jobs SET status = $2, outcome = COALESCE($3, outcome), result = COALESCE($4::jsonb, result), updated_at = $5, ended_at = $5
      WHERE id = $1 AND status IN ${FINISHABLE} RETURNING *`,
    [id, status, outcome, result ? JSON.stringify(result) : null, now]
  )
  if (!r.rows[0]) return null
  const job = toJob(r.rows[0])
  await endJobRun(job, status === 'completed' ? 'completed' : 'stopped', `job_${status}`, now)
  await recordEvent(job.contact_id, `job_${status}`, { actor, data: { jobId: job.id, outcome, ...(result ?? {}) } })
  agentFinished(job, status, outcome)
  return job
}

/** The agent (or an admin) recorded how the job ended: completes the job and its run. */
export const completeJob = (id: string, outcome: string, opts: { note?: string | null; actor?: string; now?: Date } = {}): Promise<JobRow | null> =>
  finish(id, 'completed', outcome, opts.note ? { note: opts.note } : null, opts.actor ?? 'outreach:agent', opts.now ?? new Date())

/**
 * The last word on a call that went on after its outcome, because they spoke over the goodbye: the job stays completed and
 * takes this outcome. It was already reported as finished, so that is not said again. Null when it is not a completed job.
 */
export async function changeOutcome(id: string, outcome: string, opts: { note?: string | null; actor?: string; now?: Date } = {}): Promise<JobRow | null> {
  const r = await outreachPool().query(
    `UPDATE outreach_jobs SET outcome = $2, result = COALESCE($3::jsonb, CASE WHEN outcome = $2 THEN result END), updated_at = $4, ended_at = $4
      WHERE id = $1 AND status = 'completed' RETURNING *`,
    [id, outcome, opts.note ? JSON.stringify({ note: opts.note }) : null, opts.now ?? new Date()]
  )
  if (!r.rows[0]) return null
  const job = toJob(r.rows[0])
  await recordEvent(job.contact_id, 'job_outcome', { actor: opts.actor ?? 'outreach:agent', data: { jobId: job.id, outcome, ...(opts.note ? { note: opts.note } : {}) } })
  return job
}

/** The system gave up (unreachable, no consent, stale): the job fails with an outcome and a reason. */
export const failJob = (id: string, outcome: string, reason: string, now: Date = new Date()): Promise<JobRow | null> =>
  finish(id, 'failed', outcome, { reason }, 'outreach:scheduler', now)

export async function cancelJob(id: string, actor: string, reason = 'cancelled', now: Date = new Date()): Promise<JobRow | null> {
  const job = await finish(id, 'cancelled', null, { reason }, actor, now)
  if (!job && !(await getJobById(id))) throw new JobError('Job not found', 404)
  // A new test on the same phone answers for the one it stops.
  if (job && actor !== 'workflow:test') await leaveDroppedCall(job, actor)
  return job
}

/** The call its agent had promised them went with the job: the team rings instead. The job stays cancelled whatever happens here. */
async function leaveDroppedCall(job: JobRow, actor: string): Promise<void> {
  try {
    const at = await runs.droppedCallAt(job.id)
    if (!at) return
    const c = await outreachPool().query(`SELECT * FROM outreach_contacts WHERE id = $1`, [job.contact_id])
    if (c.rows[0]) await askTheTeam({ contact: c.rows[0] as OutreachContact, actor }, wantsCall(at))
  } catch (e) {
    console.error(`[outreach] telling the team about the call job ${job.id} had promised failed:`, (e as Error)?.message)
  }
}

/** A failed or cancelled job goes back in the queue, due now, with its attempts reset. */
export async function retryJob(id: string, actor: string, now: Date = new Date()): Promise<JobRow> {
  const cur = await getJobById(id)
  if (!cur) throw new JobError('Job not found', 404)
  if (cur.status !== 'failed' && cur.status !== 'cancelled') throw new JobError(`A ${cur.status} job cannot be retried`, 409)
  const c = await outreachPool().query(`SELECT phone, status, opted_out_at FROM outreach_contacts WHERE id = $1`, [cur.contact_id])
  const contact = c.rows[0]
  if (!contact || contact.opted_out_at || contact.status === 'opted_out' || contact.status === 'suppressed' || (await isSuppressed(contact.phone))) throw new JobError('This person has opted out', 409)
  const r = await outreachPool().query(
    `UPDATE outreach_jobs SET status = 'queued', due_at = $2, attempts = 0, outcome = NULL, result = NULL, ended_at = NULL, updated_at = $2 WHERE id = $1 AND status IN ('failed', 'cancelled') RETURNING *`,
    [id, now]
  )
  if (!r.rows[0]) throw new JobError('The job changed; reload and try again', 409)
  await recordEvent(cur.contact_id, 'job_retried', { actor, data: { jobId: id } })
  return toJob(r.rows[0])
}

/** A non-terminal status change (queued, active, waiting, handed_off); ended jobs stay ended. */
export async function setJobStatus(id: string, status: 'queued' | 'active' | 'waiting' | 'handed_off', opts: { dueAt?: Date; attempts?: number; now?: Date } = {}): Promise<JobRow | null> {
  const r = await outreachPool().query(
    `UPDATE outreach_jobs SET status = $2, due_at = COALESCE($3, due_at), attempts = COALESCE($4, attempts), updated_at = $5 WHERE id = $1 AND status IN ${FINISHABLE} RETURNING *`,
    [id, status, opts.dueAt ?? null, opts.attempts ?? null, opts.now ?? new Date()]
  )
  return r.rows[0] ? toJob(r.rows[0]) : null
}

/** The job a run serves, or null (a Showcase lead run, or no run). */
export async function jobOfRun(run: Pick<AgentRunRow, 'job_id'> | null): Promise<JobRow | null> {
  return run?.job_id ? getJobById(run.job_id) : null
}

/** The job a call was placed or answered for, open or closed; a ring-back's is that of the call it replaces. Null for a call without one. */
export async function jobOfCall(callId: string): Promise<JobRow | null> {
  const r = await outreachPool().query(
    `WITH RECURSIVE line(id) AS (
       SELECT $1::uuid
       UNION SELECT (e.data->>'fromCallId')::uuid FROM line l JOIN outreach_events e ON e.call_id = l.id AND e.kind = 'redial'
     )
     SELECT j.* FROM line l
       JOIN outreach_events e ON e.call_id = l.id AND e.kind IN ('job_call', 'agent_call', 'inbound_call_answered')
       JOIN outreach_jobs j ON j.id = (e.data->>'jobId')::uuid LIMIT 1`,
    [callId]
  )
  return r.rows[0] ? toJob(r.rows[0]) : null
}

/**
 * A workflow step waits for this job's call to end, and rings again by itself: that call names its run. A job the workflow handed to
 * an agent has no such call, so its agent does the ringing.
 */
export async function isStepJob(job: Pick<JobRow, 'id' | 'contact_id' | 'source_ref'>, call: { workflow_run_id?: string | null } | null): Promise<boolean> {
  if (!job.source_ref?.startsWith('workflow:')) return false
  if (call) return !!call.workflow_run_id
  const r = await outreachPool().query(
    `SELECT 1 FROM outreach_events e JOIN outreach_calls c ON c.id = e.call_id
      WHERE e.contact_id = $1 AND e.kind IN ('job_call', 'agent_call', 'inbound_call_answered') AND e.data->>'jobId' = $2 AND c.workflow_run_id IS NOT NULL LIMIT 1`,
    [job.contact_id, job.id]
  )
  return !!r.rows[0]
}

/** The job the contact is in the middle of (active or waiting), if any. */
export async function liveJobOf(contactId: string): Promise<JobRow | null> {
  const r = await outreachPool().query(`SELECT * FROM outreach_jobs WHERE contact_id = $1 AND status = ANY($2) ORDER BY updated_at DESC LIMIT 1`, [contactId, LIVE_JOB_STATUSES])
  return r.rows[0] ? toJob(r.rows[0]) : null
}

export const isTerminalJob = (j: Pick<JobRow, 'status'>) => TERMINAL.includes(j.status)
