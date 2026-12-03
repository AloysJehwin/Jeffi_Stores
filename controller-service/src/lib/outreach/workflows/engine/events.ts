import { outreachPool } from '../../db'
import { normalizePhone } from '../../phone'
import type { OutreachContact } from '../../types'
import { nodePorts } from '../node-manifest'
import { NODE_EXECUTORS } from '../nodes'
import { isKeepWaiting, type KeepWaiting, type ResumeResult } from '../nodes/types'
import { logRunEvent } from '../run-log'
import { toRun } from '../runs'
import type { WaitSpec, WorkflowEvent, WorkflowRunRow } from '../types'
import { advanceRun } from './drive'
import { claim, freshContact, load, log, nodeContext, save } from './state'

// ---- events and timeouts ----

export async function resumeFor(run: WorkflowRunRow, what: WorkflowEvent | 'timeout'): Promise<ResumeResult | KeepWaiting | null> {
  const l = await load(run)
  const node = l?.nodes.get(run.wait?.nodeId ?? '')
  if (!l || !node) return null
  const fallback = (): ResumeResult => {
    const ports = nodePorts(node)
    return what === 'timeout' ? { port: ports.includes('timeout') ? 'timeout' : ports.includes('failed') ? 'failed' : ports[0] ?? 'out', output: { timedOut: true } } : { port: ports[0] ?? 'out', output: { ...what.data } }
  }
  const exec = NODE_EXECUTORS[node.type]
  if (!exec?.resume) return fallback()
  try {
    const contact = await freshContact(run.subject_id)
    if (!contact) return fallback()
    return await exec.resume(nodeContext(run, l, node, contact, new Date()), what)
  } catch (e) {
    log(`resume of ${node.type} failed`, e)
    return fallback()
  }
}

// A list in `match` accepts any of its values (a team waiting on several jobs).
const matches = (wait: WaitSpec | null, data: Record<string, unknown>): boolean =>
  !!wait && Object.entries(wait.match ?? {}).every(([k, v]) => (Array.isArray(v) ? v.some(x => String(x) === String(data?.[k])) : String(data?.[k]) === String(v)))

/** A resume that is not done: saves the node's progress (and a narrowed match) on the run, which stays parked. */
async function keepWaiting(runId: string, k: KeepWaiting, waitNodeId: string | null = null): Promise<void> {
  const run = await claim(runId, new Date(), waitNodeId)
  if (!run) return
  const id = run.wait?.nodeId
  if (run.wait && id) {
    const prev = run.context.nodes[id]
    run.context.nodes[id] = { ...(prev && typeof prev === 'object' ? (prev as Record<string, unknown>) : {}), ...(k.progress ?? {}) }
    if (k.match) run.wait = { ...run.wait, match: k.match }
    await save(run, false)
  } else {
    await outreachPool().query(`UPDATE workflow_runs SET lease_until = NULL WHERE id = $1`, [run.id])
  }
}

/**
 * Resumes the run waiting for this event on this subject, if any: the newest wait when several match. Never throws;
 * callers use `void emitWorkflowEvent(...)` or look at `resumed`.
 */
export async function emitWorkflowEvent(event: WorkflowEvent): Promise<{ resumed: number }> {
  try {
    if (event.subjectType !== 'contact' || !event.subjectId) return { resumed: 0 }
    const r = await outreachPool().query(
      `SELECT * FROM workflow_runs WHERE subject_type = 'contact' AND subject_id = $1 AND status = 'waiting' AND (wait->>'event' = $2 OR wait->'events' @> to_jsonb($2::text)) ORDER BY updated_at DESC`,
      [event.subjectId, event.kind]
    )
    const hit = (r.rows ?? []).map(toRun).find(run => matches(run.wait, event.data ?? {}))
    if (!hit) return { resumed: 0 }
    const res = await resumeFor(hit, event)
    if (!res) return { resumed: 0 }
    const keep = isKeepWaiting(res)
    await logRunEvent(hit.id, hit.workflow_id, { kind: 'event', message: `Event in: ${event.kind}${keep ? ' (still waiting)' : ''}`, data: event.data ?? null, nodeId: hit.wait?.nodeId ?? null }).catch(() => {})
    if (keep) {
      await keepWaiting(hit.id, res, hit.wait?.nodeId ?? null)
      return { resumed: 1 }
    }
    return { resumed: (await advanceRun(hit.id, res, hit.wait?.nodeId ?? null)) ? 1 : 0 }
  } catch (e) {
    log('event not delivered', e)
    return { resumed: 0 }
  }
}

/** site.ready / site.published for the contact's Showcase site (build and publish know the contact, not the site). */
export async function emitSiteEvent(contactId: string, kind: 'site.ready' | 'site.published', extra: Record<string, unknown> = {}): Promise<{ resumed: number }> {
  try {
    const r = await outreachPool().query(`SELECT showcase_site_id FROM outreach_contacts WHERE id = $1`, [contactId])
    return await emitWorkflowEvent({ kind, subjectType: 'contact', subjectId: contactId, data: { siteId: r.rows?.[0]?.showcase_site_id ?? null, ...extra } })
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
        WHERE c.phone = $1 AND w.status = 'waiting' AND (w.wait->>'event' = 'whatsapp.reply' OR w.wait->'events' @> '"whatsapp.reply"'::jsonb) ORDER BY w.updated_at DESC LIMIT 1`,
      [e164]
    )
    return r.rows[0] ?? null
  } catch (e) {
    log('waiting contact lookup failed', e)
    return null
  }
}
