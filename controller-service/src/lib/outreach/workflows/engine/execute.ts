import { phoneBusy } from '../../agent/jobs'
import { settingsProgram } from '../../agent/runtime'
import { outreachPool } from '../../db'
import { getProgramState } from '../../program-state'
import { mayReach } from '../../reach'
import { isSuppressed } from '../../suppress'
import type { OutreachContact } from '../../types'
import type { NodeSpec } from '../node-manifest'
import { NODE_EXECUTORS } from '../nodes'
import { NIL_UUID } from '../nodes/shared'
import { withNodeSignal, type NodeContext } from '../nodes/types'
import type { NodeResult } from '../types'
import { dryNode, isDry } from '../dry-run'

const DISABLED_RETRY_MIN = 30
const BUSY_RETRY_MIN = 5
const AGENT_NODES = new Set(['ai.agent', 'call.place', 'agent.team'])

// ---- the gate ----

/** Every channel node goes through here first: who may be contacted, and when. Null lets the node run. */
async function gate(contact: OutreachContact): Promise<NodeResult | null> {
  if (contact.opted_out_at || contact.status === 'opted_out' || contact.status === 'suppressed' || (await isSuppressed(contact.phone))) return { kind: 'end', outcome: 'opted_out' }
  if (contact.handoff_at) return { kind: 'end', outcome: 'handed_off' }
  const state = await getProgramState(settingsProgram(contact)).catch(() => null)
  if (!mayReach(state, contact.phone)) return { kind: 'delay', until: new Date(Date.now() + DISABLED_RETRY_MIN * 60_000).toISOString(), blocked: true, reason: 'program_disabled' }
  return null
}

/**
 * The per-phone advisory lock is held (in a transaction) while the node runs, so the job runner's claim for the same
 * number waits behind it. Agent nodes also refuse while any job or agent run holds the phone; other sends only while a
 * call is live, since an idle Showcase run is no reason to hold back a message.
 */
async function withPhoneLock(contact: OutreachContact, type: string, fn: () => Promise<NodeResult>): Promise<NodeResult> {
  const client = await outreachPool().connect()
  try {
    await client.query('BEGIN')
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [contact.phone])
    const busy = AGENT_NODES.has(type)
      ? await phoneBusy(contact.phone, NIL_UUID, client)
      : (await client.query(`SELECT 1 FROM outreach_calls oc JOIN outreach_contacts c ON c.id = oc.contact_id WHERE c.phone = $1 AND oc.ended_at IS NULL LIMIT 1`, [contact.phone])).rows.length > 0
    if (busy) {
      await client.query('ROLLBACK')
      return { kind: 'delay', until: new Date(Date.now() + BUSY_RETRY_MIN * 60_000).toISOString(), blocked: true, reason: 'phone_busy' }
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

/** Runs the node with its abort signal reachable from helpers that take no context. */
export const execute = (ctx: NodeContext, spec: NodeSpec): Promise<NodeResult> => withNodeSignal(ctx.signal, () => runNode(ctx, spec))

async function runNode(ctx: NodeContext, spec: NodeSpec): Promise<NodeResult> {
  const exec = NODE_EXECUTORS[ctx.node.type]
  // Dry run (contract C8): channel nodes and http.request render what they would send; no gate, no phone lock, no sender.
  if (isDry(ctx)) {
    const dry = dryNode(ctx)
    if (dry) return dry
  }
  if (!spec.channel) return exec.execute(ctx)
  const blocked = await gate(ctx.contact)
  if (blocked) return blocked
  return withPhoneLock(ctx.contact, ctx.node.type, () => exec.execute(ctx))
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

// An error worth trying again: not a send whose delivery is unknown, not a bad configuration.
export const retryable = (error: string) => !/^(send_unconfirmed|missing_secret|bad_header|invalid_result|unknown_node|node_missing)/.test(error)
