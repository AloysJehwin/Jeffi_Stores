import { outreachPool, type Queryable } from '../db'
import { recordEvent } from '../events'
import { agentFinished } from './finished'
import type { AgentChannel, AgentRunRow, AgentRunStatus, AgentTaskKind, AgentTaskRow } from './types'

// outreach_agent_runs / outreach_agent_tasks: one open run per contact (partial unique index), tasks the agent leaves
// itself (a follow-up call, a WhatsApp turn). Plain SQL; every function takes the flagship pool.

const OPEN = `status IN ('active', 'handed_off')`

export async function getOpenRun(contactId: string, db: Queryable = outreachPool()): Promise<AgentRunRow | null> {
  const r = await db.query(`SELECT * FROM outreach_agent_runs WHERE contact_id = $1 AND ${OPEN} ORDER BY started_at DESC LIMIT 1`, [contactId])
  return r.rows[0] ?? null
}

/** A new run, or the contact's existing open one when another process won the race. */
export async function createRun(input: { contactId: string; skillVersionId: string | null; skillRef: string; jobId?: string | null }): Promise<AgentRunRow> {
  const pool = outreachPool()
  await pool.query(
    `INSERT INTO outreach_agent_runs (contact_id, skill_version_id, skill_ref, job_id) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
    [input.contactId, input.skillVersionId, input.skillRef, input.jobId ?? null]
  )
  const run = await getOpenRun(input.contactId, pool)
  if (!run) throw new Error(`No open agent run for contact ${input.contactId}`)
  return run
}

/** The job's open run, or its latest one. */
export async function getJobRun(jobId: string, db: Queryable = outreachPool()): Promise<AgentRunRow | null> {
  const r = await db.query(`SELECT * FROM outreach_agent_runs WHERE job_id = $1 ORDER BY (${OPEN}) DESC, started_at DESC LIMIT 1`, [jobId])
  return r.rows[0] ?? null
}

export async function recordTurn(runId: string, channel: AgentChannel, costPaise: number, now: Date): Promise<void> {
  const cost = Number.isFinite(costPaise) && costPaise > 0 ? Math.round(costPaise) : 0
  await outreachPool().query(
    `UPDATE outreach_agent_runs SET turns = turns + 1, spend_paise = spend_paise + $3, last_channel = $2, last_turn_at = $4, updated_at = $4 WHERE id = $1`,
    [runId, channel, cost, now]
  )
}

export async function setRunStatus(runId: string, status: AgentRunStatus, now: Date): Promise<void> {
  await outreachPool().query(
    `UPDATE outreach_agent_runs SET status = $2::text, updated_at = $3, ended_at = CASE WHEN $2::text IN ('completed', 'stopped') THEN $3::timestamptz ELSE NULL END WHERE id = $1`,
    [runId, status, now]
  )
}

/** The agent stops: the contact is flagged, the open run is handed off, pending tasks are cancelled. Status unchanged. */
export async function handOff(input: { contactId: string; reason: string; channel: AgentChannel; actor: string; now: Date }): Promise<void> {
  const pool = outreachPool()
  await pool.query(`UPDATE outreach_contacts SET handoff_at = $2, handoff_reason = $3, updated_at = now() WHERE id = $1`, [input.contactId, input.now, input.reason])
  await pool.query(`UPDATE outreach_agent_runs SET status = 'handed_off', updated_at = $2 WHERE contact_id = $1 AND status = 'active'`, [input.contactId, input.now])
  const jobs = await pool.query(
    `UPDATE outreach_jobs SET status = 'handed_off', updated_at = $2 WHERE status IN ('active', 'waiting') AND id IN (SELECT job_id FROM outreach_agent_runs WHERE contact_id = $1 AND status = 'handed_off' AND job_id IS NOT NULL) RETURNING id`,
    [input.contactId, input.now]
  )
  await cancelTasks(input.contactId, 'handoff')
  await recordEvent(input.contactId, 'handoff', { actor: input.actor, data: { reason: input.reason, channel: input.channel } })
  // A workflow's AI agent node waits for its job to finish; a hand-off is one way it does.
  for (const j of (jobs?.rows ?? []) as { id: string }[]) agentFinished({ id: j.id, contact_id: input.contactId }, 'handed_off', null)
}

/** An admin resumes the agent. False when nothing was handed off. */
export async function resume(contactId: string, actor: string, now: Date): Promise<boolean> {
  const pool = outreachPool()
  const c = await pool.query(
    `UPDATE outreach_contacts SET handoff_at = NULL, handoff_reason = NULL, updated_at = now() WHERE id = $1 AND handoff_at IS NOT NULL RETURNING id`,
    [contactId]
  )
  const r = await pool.query(`UPDATE outreach_agent_runs SET status = 'active', updated_at = $2 WHERE contact_id = $1 AND status = 'handed_off' RETURNING id`, [contactId, now])
  await pool.query(
    `UPDATE outreach_jobs SET status = 'active', updated_at = $2 WHERE status = 'handed_off' AND id IN (SELECT job_id FROM outreach_agent_runs WHERE contact_id = $1 AND status = 'active' AND job_id IS NOT NULL)`,
    [contactId, now]
  )
  const did = (c.rows?.length ?? 0) > 0 || (r.rows?.length ?? 0) > 0
  if (did) await recordEvent(contactId, 'agent_resumed', { actor })
  return did
}

/** A fresh test of a test number: an earlier hand-off no longer holds the agent back, and the runs it stopped end. */
export async function endHandoff(contactId: string, now: Date): Promise<void> {
  const pool = outreachPool()
  await pool.query(`UPDATE outreach_contacts SET handoff_at = NULL, handoff_reason = NULL, updated_at = now() WHERE id = $1`, [contactId])
  await pool.query(`UPDATE outreach_agent_runs SET status = 'stopped', ended_at = $2, updated_at = $2 WHERE contact_id = $1 AND status = 'handed_off'`, [contactId, now])
}

export async function scheduleTask(input: {
  runId: string
  contactId: string
  kind: AgentTaskKind
  dueAt: Date
  reason?: string | null
  instruction?: string | null
  createdBy: string
}): Promise<AgentTaskRow> {
  const r = await outreachPool().query(
    `INSERT INTO outreach_agent_tasks (run_id, contact_id, kind, due_at, reason, instruction, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [input.runId, input.contactId, input.kind, input.dueAt, input.reason ?? null, input.instruction ?? null, input.createdBy]
  )
  return r.rows[0]
}

export async function cancelTasks(contactId: string, reason: string, kind?: AgentTaskKind): Promise<number> {
  const params: unknown[] = [contactId, JSON.stringify({ reason })]
  if (kind) params.push(kind)
  const r = await outreachPool().query(
    `UPDATE outreach_agent_tasks SET status = 'cancelled', result = $2::jsonb, done_at = now() WHERE contact_id = $1 AND status = 'pending'${kind ? ' AND kind = $3' : ''}`,
    params
  )
  return r.rowCount ?? 0
}

/** Cancels the pending tasks of one job's runs only, leaving what other jobs booked for the contact. */
export async function cancelJobTasks(jobId: string, reason: string): Promise<number> {
  const r = await outreachPool().query(
    `UPDATE outreach_agent_tasks SET status = 'cancelled', result = $2::jsonb, done_at = now()
      WHERE status = 'pending' AND run_id IN (SELECT id FROM outreach_agent_runs WHERE job_id = $1)`,
    [jobId, JSON.stringify({ reason })]
  )
  return r.rowCount ?? 0
}

/** Due pending tasks, claimed for this process (SKIP LOCKED): status running, attempts + 1. */
export async function claimDueTasks(now: Date, limit: number): Promise<AgentTaskRow[]> {
  const r = await outreachPool().query(
    `UPDATE outreach_agent_tasks SET status = 'running', attempts = attempts + 1
      WHERE id IN (SELECT id FROM outreach_agent_tasks WHERE status = 'pending' AND due_at <= $1 ORDER BY due_at LIMIT $2 FOR UPDATE SKIP LOCKED)
      RETURNING *`,
    [now, limit]
  )
  return (r.rows as AgentTaskRow[]).sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime())
}

/** 'pending' with a dueAt reschedules; the other statuses end the task. */
export async function finishTask(id: string, status: 'done' | 'failed' | 'cancelled' | 'pending', result?: Record<string, unknown> | null, dueAt?: Date): Promise<void> {
  const json = result ? JSON.stringify(result) : null
  if (status === 'pending') {
    await outreachPool().query(`UPDATE outreach_agent_tasks SET status = 'pending', due_at = COALESCE($3, due_at), result = $2::jsonb, done_at = NULL WHERE id = $1`, [id, json, dueAt ?? null])
    return
  }
  await outreachPool().query(`UPDATE outreach_agent_tasks SET status = $2, result = $3::jsonb, done_at = now() WHERE id = $1`, [id, status, json])
}

export async function listTasks(contactId: string, limit = 20): Promise<AgentTaskRow[]> {
  const r = await outreachPool().query(`SELECT * FROM outreach_agent_tasks WHERE contact_id = $1 ORDER BY created_at DESC LIMIT $2`, [contactId, Math.min(Math.max(limit, 1), 200)])
  return r.rows
}

export async function pendingTaskCount(contactId: string): Promise<number> {
  const r = await outreachPool().query(`SELECT count(*)::int AS n FROM outreach_agent_tasks WHERE contact_id = $1 AND status = 'pending'`, [contactId])
  return Number(r.rows[0]?.n ?? 0)
}

/** When the agents of these jobs ring next: the latest call they have booked (since `since`, if given). Null when none is. */
export async function bookedCallAt(jobIds: string[], since: string | null = null): Promise<Date | null> {
  const r = await outreachPool().query(
    `SELECT max(t.due_at) AS due FROM outreach_agent_tasks t JOIN outreach_agent_runs r ON r.id = t.run_id
      WHERE r.job_id = ANY($1::uuid[]) AND t.kind = 'call' AND t.status IN ('pending', 'running') AND ($2::timestamptz IS NULL OR t.created_at >= $2)`,
    [jobIds, since]
  )
  return r.rows[0]?.due ? new Date(r.rows[0].due) : null
}

/** One of these jobs' agents is on a call with them now, a ring-back included (as `jobOfCall` finds a call's job). */
export async function onCallNow(jobIds: string[]): Promise<boolean> {
  const r = await outreachPool().query(
    `WITH RECURSIVE line(id) AS (
       SELECT c.id FROM outreach_calls c WHERE c.ended_at IS NULL AND c.contact_id IN (SELECT contact_id FROM outreach_jobs WHERE id = ANY($1::uuid[]))
       UNION SELECT (e.data->>'fromCallId')::uuid FROM line l JOIN outreach_events e ON e.call_id = l.id AND e.kind = 'redial'
     )
     SELECT 1 FROM line l
       JOIN outreach_events e ON e.call_id = l.id AND e.kind IN ('job_call', 'agent_call', 'inbound_call_answered') AND e.data->>'jobId' = ANY($1::text[]) LIMIT 1`,
    [jobIds]
  )
  return !!r.rows[0]
}

/** The contact `c` has not asked to be left alone: nobody rings one who has, the team included. */
const MAY_RING = `c.opted_out_at IS NULL AND c.status NOT IN ('opted_out', 'suppressed') AND NOT EXISTS (SELECT 1 FROM outreach_suppressions s WHERE s.phone = c.phone)`

/**
 * The call a job's agent had still booked when the job was closed just now, by its outcome or by a cancel, and the booking with it.
 * Null when there was none, or they may not be rung.
 */
export async function droppedCallAt(jobId: string): Promise<Date | null> {
  const r = await outreachPool().query(
    `SELECT max(t.due_at) AS due FROM outreach_agent_tasks t JOIN outreach_agent_runs r ON r.id = t.run_id JOIN outreach_contacts c ON c.id = t.contact_id
      WHERE r.job_id = $1 AND t.kind = 'call' AND t.status = 'cancelled' AND t.result->>'reason' IN ('job_completed', 'job_cancelled')
        AND t.done_at > now() - interval '1 minute' AND ${MAY_RING}`,
    [jobId]
  )
  return r.rows[0]?.due ? new Date(r.rows[0].due) : null
}

/** The time a workflow step's own call promised to ring them back, while it is still to come. Null when there is none, or they may not be rung. */
export async function callbackOn(callId: string, now: Date): Promise<Date | null> {
  const r = await outreachPool().query(
    `SELECT oc.callback_at AS due FROM outreach_calls oc JOIN outreach_contacts c ON c.id = oc.contact_id WHERE oc.id = $1 AND oc.callback_at > $2 AND ${MAY_RING}`,
    [callId, now]
  )
  return r.rows[0]?.due ? new Date(r.rows[0].due) : null
}
