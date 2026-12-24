import { maskPhone } from '../../agent/guards'
import { cancelJob, LIVE_JOB_STATUSES, phoneHolder } from '../../agent/jobs'
import { cancelTasks } from '../../agent/runs'
import { settingsProgram } from '../../agent/runtime'
import { outreachPool, type Queryable } from '../../db'
import { normalizePhone } from '../../phone'
import { getProgramState } from '../../program-state'
import { mayReach } from '../../reach'
import type { OutreachContact } from '../../types'
import type { NodeSpec } from '../node-manifest'
import { isAgentNode } from '../library/hooks'
import { executorOf } from '../library/registry'
import { takeoverHold } from '../nodes/apps-shared'
import { NIL_UUID } from '../nodes/shared'
import { withNodeSignal, type NodeContext } from '../nodes/types'
import { currentRunLog } from '../run-log'
import type { NodeResult } from '../types'
import { dryNode, isDry } from '../dry-run'
import { isTestNumber, NO_CONTACT, recipientRefusal, recipientScope, upsertRecipient } from '../recipient'

const DISABLED_RETRY_MIN = 30
const BUSY_RETRY_MIN = 5

// ---- the gate ----

/** Every channel node goes through here first: who may be contacted, and when. Null lets the node run. */
async function gate(contact: OutreachContact): Promise<NodeResult | null> {
  if (contact.opted_out_at || contact.status === 'opted_out' || contact.status === 'suppressed' || (await recipientRefusal(contact.phone))) return { kind: 'end', outcome: 'opted_out' }
  const held = await takeoverHold(contact)
  if (held) return held
  if (contact.handoff_at) return { kind: 'end', outcome: 'handed_off' }
  const state = await getProgramState(settingsProgram(contact)).catch(() => null)
  if (!mayReach(state, contact.phone)) return { kind: 'delay', until: new Date(Date.now() + DISABLED_RETRY_MIN * 60_000).toISOString(), blocked: true, reason: 'program_disabled' }
  return null
}

/**
 * The per-phone advisory lock is held (in a transaction) while the node runs, so the job runner's claim for the same
 * number waits behind it. Agent nodes also refuse while any job or agent run holds the phone; other sends only while a
 * call is live, since an idle Showcase run is no reason to hold back a message. The call an agent sends from
 * (`ownCall`) does not hold its own tools back, except an SMS: nobody is asked for a yes to that.
 */
async function withPhoneLock(contact: OutreachContact, type: string, fn: () => Promise<NodeResult>, takeOver: () => Promise<boolean> = async () => false, ownCall: string | null = null): Promise<NodeResult> {
  const client = await outreachPool().connect()
  try {
    await client.query('BEGIN')
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [contact.phone])
    let heldBy = isAgentNode(type)
      ? await phoneHolder(contact.phone, NIL_UUID, client)
      : (await client.query(`SELECT 'call' AS kind, oc.id, oc.started_at AS since FROM outreach_calls oc JOIN outreach_contacts c ON c.id = oc.contact_id WHERE c.phone = $1 AND oc.ended_at IS NULL AND oc.id IS DISTINCT FROM $2::uuid LIMIT 1`, [contact.phone, ownCall])).rows[0] ?? null
    if (heldBy && isAgentNode(type) && (await takeOver())) {
      const freed = await releaseTestPhone(contact.phone, client)
      if (freed.length) {
        currentRunLog()?.add({ level: 'warn', kind: 'node', message: `Test number ${maskPhone(contact.phone)}: closed ${freed.join(', ')} left on it, so this test can go ahead`, data: { freed } })
        heldBy = await phoneHolder(contact.phone, NIL_UUID, client)
      }
    }
    if (heldBy) {
      await client.query('ROLLBACK')
      return { kind: 'delay', until: new Date(Date.now() + BUSY_RETRY_MIN * 60_000).toISOString(), blocked: true, reason: 'phone_busy', heldBy: { ...heldBy } }
    }
    const r = await fn()
    await client.query('COMMIT')
    return r
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

/**
 * A live test on a test number takes the phone back from what earlier runs left on it (an old lead's AI conversation, a
 * cancelled test's job), which would otherwise hold every test as phone_busy. A live call still holds it. Writes go
 * through the pool, committed at once, so the node's own run insert never waits on this transaction.
 */
async function releaseTestPhone(phone: string, client: Queryable): Promise<string[]> {
  const live = await client.query(`SELECT 1 FROM outreach_calls oc JOIN outreach_contacts c ON c.id = oc.contact_id WHERE c.phone = $1 AND oc.ended_at IS NULL LIMIT 1`, [phone])
  if (live.rows.length) return []
  const freed: string[] = []
  const pool = outreachPool()
  const jobs = await client.query(`SELECT j.id FROM outreach_jobs j JOIN outreach_contacts c ON c.id = j.contact_id WHERE c.phone = $1 AND j.status = ANY($2)`, [phone, LIVE_JOB_STATUSES])
  for (const j of jobs.rows) {
    if (await cancelJob(j.id, 'workflow:test', 'taken_over_by_test').catch(() => null)) freed.push(`agent job ${String(j.id).slice(0, 8)}`)
  }
  const r = await pool.query(
    `UPDATE outreach_agent_runs r SET status = 'stopped', updated_at = now(), ended_at = now() FROM outreach_contacts c WHERE c.id = r.contact_id AND c.phone = $1 AND r.status = 'active' RETURNING r.id, r.contact_id, r.skill_ref`,
    [phone]
  )
  for (const x of r.rows ?? []) {
    await cancelTasks(x.contact_id, 'taken_over_by_test').catch(() => 0)
    freed.push(`the AI conversation ${x.skill_ref ?? String(x.id).slice(0, 8)}`)
  }
  return freed
}

/** Runs the node with its abort signal reachable from helpers that take no context. */
export const execute = (ctx: NodeContext, spec: NodeSpec): Promise<NodeResult> => withNodeSignal(ctx.signal, () => runNode(ctx, spec))

async function runNode(ctx: NodeContext, spec: NodeSpec): Promise<NodeResult> {
  const exec = executorOf(ctx.node.type)
  if (!exec) return { kind: 'fail', error: `unknown_node:${ctx.node.type}` }
  // Dry run (contract C8): channel nodes and http.request render what they would send; no gate, no phone lock, no sender.
  if (isDry(ctx)) {
    const dry = dryNode(ctx)
    if (dry) return dry
  }
  if (!spec.channel) return exec.execute(ctx)
  // The number this node reaches: its `to`, else the run's subject.
  const to = normalizePhone(String(ctx.config.to ?? ''))
  if (to && to !== ctx.contact.phone) {
    // A live test reaches only the program's test numbers, whether the run's subject or a node's To.
    if (ctx.run.is_test && !ctx.run.is_dry && !(await isTestNumber(to))) return { kind: 'fail', error: `not_test_number: ${to} is not a test number (Settings › Test numbers); run it dry or add it there` }
    ctx.contact = await upsertRecipient(to, { overwrite: !!ctx.run.is_test && !ctx.run.is_dry })
    ctx.scope = { ...ctx.scope, recipient: recipientScope(ctx.contact) }
  }
  if (ctx.contact === NO_CONTACT || !ctx.contact.phone) return { kind: 'fail', error: "no_recipient: set the node's To or give the trigger a phone input" }
  const blocked = await gate(ctx.contact)
  if (blocked) return blocked
  const contact = ctx.contact
  return withPhoneLock(contact, ctx.node.type, () => exec.execute(ctx), async () => !!ctx.run.is_test && !ctx.run.is_dry && (await isTestNumber(contact.phone)), ctx.node.type === 'sms' ? null : ctx.liveCall?.id)
}

/** The node's time limit: `onTimeout` aborts its signal; a node that ignores the signal has its late answer dropped. */
export function withTimeout<T>(p: Promise<T>, ms: number, onTimeout?: () => void): Promise<T> {
  p.catch(() => {})
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      onTimeout?.()
      reject(new Error('node_timeout'))
    }, ms)
  })
  return Promise.race([p, limit]).finally(() => clearTimeout(timer))
}

// An error worth trying again: not a send whose delivery is unknown, not a bad configuration, not a refusal that will not change.
export const retryable = (error: string) =>
  !/^(send_unconfirmed|missing_secret|bad_header|invalid_result|unknown_node|node_missing|blocked_too_long|dnd|suppressed|opted_out|program_disabled|call_limit|not_test_number|no_recipient)/.test(error)
