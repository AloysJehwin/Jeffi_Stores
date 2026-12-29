import { outreachPool } from '../db'
import { DndRefusedError, dndStanding, markDndChecked, type DndEvidence } from '../dnd-checked'
import { normalizePhone } from '../phone'
import { attachedAgent } from './attach'
import { ExecutionInputError, text, type RowProblem } from './execution-rows'
import { upsertRecipient, type RecipientDisplay } from './recipient'
import { currentRunLog } from './run-log'
import { getVersion, getWorkflowRow, WorkflowError } from './store'
import { isTestRecipient } from './test-numbers'
import type { NodeResult, WorkflowGraph, WorkflowNode, WorkflowRunRow, WorkflowSettings } from './types'

// The DND rule around a workflow's advertising calls: a start by hand needs every number clear, a test number or a
// person's tick; a run nobody watches (a list, an event) ends quietly at the call with the reason, and the team hears once
// per list and day.

export interface DndTick {
  phone: string
  evidence: DndEvidence
}

export const UNCHECKED_WORDS = 'Not called: this number is not checked against the do-not-disturb list yet'
export const LISTED_WORDS = 'Not called: this number is on the do-not-disturb list'

/** A step that dials out: a call, or a Phone Call placing one (answering is the caller's call, not ours). */
const dialsOut = (n: WorkflowNode): boolean => n.type === 'call.place' || (n.type === 'phone_call' && (text(n.config?.operation) || 'place') === 'place')

/** The agents a graph's outgoing calls dial with: an attached AI Agent's, else an older call's own. */
export function callSkillIds(graph: WorkflowGraph): string[] {
  const ids = new Set<string>()
  for (const n of graph.nodes) {
    if (n.disabled || !dialsOut(n)) continue
    const agent = attachedAgent(graph, n.id)
    const id = text(agent ? agent.config?.skillId : n.config?.skillId)
    if (id) ids.add(id)
  }
  return [...ids]
}

/** Whether a run may place an advertising call, as the dialler decides it; an agent named by a template counts. */
export async function hasAdvertisingCall(graph: WorkflowGraph): Promise<boolean> {
  const ids = callSkillIds(graph)
  if (!ids.length) return false
  const [{ advertises }, { getAgent }, { agentIdOf }] = await Promise.all([import('../agent/runtime'), import('../agent/skill/store'), import('./nodes/agent-pick')])
  for (const ref of ids) {
    if (ref.includes('{{')) return true
    const id = await agentIdOf(ref)
    const agent = id ? await getAgent(id) : null
    if (agent && advertises(agent.resolved.skill.meta)) return true
  }
  return false
}

export type StartStanding = 'clear' | 'dnd' | 'unknown' | 'test'

/** For the start form: whether the published workflow places an advertising call, and where each typed number stands. */
export async function startStanding(workflowId: string, phones: string[]): Promise<{ advertises: boolean; numbers: Record<string, StartStanding> }> {
  const wf = await getWorkflowRow(workflowId)
  if (!wf) throw new WorkflowError('Workflow not found', 404)
  const graph = (wf.current_version_id ? (await getVersion(wf.current_version_id))?.graph : null) ?? wf.draft_graph
  if (!(await hasAdvertisingCall(graph))) return { advertises: false, numbers: {} }
  const standing = await dndStanding(phones)
  const numbers: Record<string, StartStanding> = {}
  for (const [phone, s] of standing) numbers[phone] = (await isTestRecipient(phone, wf.settings)) ? 'test' : s
  return { advertises: true, numbers }
}

const displayOf = (row: Record<string, unknown>): RecipientDisplay => {
  const d: RecipientDisplay = {}
  for (const [k, v] of [['business_name', row.business_name], ['name', row.owner_name || row.name], ['category', row.category], ['city', row.city], ['language', row.language]] as const) {
    if (text(v)) d[k] = text(v)
  }
  return d
}

/**
 * A production start by hand: each number must be clear, a test number or carry a person's tick; a number on the DND
 * list is refused, tick or not. Refuses with the rows before anything is made; otherwise returns what clears the ticked
 * numbers, to run once the execution is sure to be made (their contacts are made first, as the run would make them).
 */
export async function checkStartNumbers(rows: Record<string, unknown>[], subject: string | null, ticks: DndTick[], settings: WorkflowSettings | null | undefined, actor: { id?: string | null; label: string }): Promise<() => Promise<void>> {
  const nothing = async () => {}
  if (!subject) return nothing
  const phones = rows.map(r => normalizePhone(text(r[subject])))
  const standing = await dndStanding(phones.filter((p): p is string => !!p))
  const ticked = new Map<string, DndEvidence>()
  for (const t of ticks) {
    const p = normalizePhone(t.phone)
    if (p) ticked.set(p, t.evidence)
  }
  const problems: RowProblem[] = []
  const clear: { row: number; phone: string; evidence: DndEvidence }[] = []
  for (const [i, phone] of phones.entries()) {
    if (!phone || (await isTestRecipient(phone, settings))) continue
    const s = standing.get(phone) ?? 'unknown'
    if (s === 'clear') continue
    const evidence = ticked.get(phone)
    if (s === 'dnd') problems.push({ row: i, missing: [], problems: [], error: 'This number is on the do-not-disturb list, so it is not called' })
    else if (evidence) clear.push({ row: i, phone, evidence })
    else problems.push({ row: i, missing: [], problems: [], error: 'Not checked against the do-not-disturb list yet: tick that the shop agreed to a call or that you checked this number' })
  }
  if (problems.length) throw new ExecutionInputError(`Row ${problems[0].row + 1}: ${problems[0].error}`, undefined, problems)
  if (!clear.length) return nothing
  return async () => {
    for (const c of clear) {
      await upsertRecipient(c.phone, { display: displayOf(rows[c.row]) })
      // Put on the list since the check (a list import in between): refused with its row like the rest.
      await markDndChecked(c.phone, c.evidence, actor).catch(e => {
        if (!(e instanceof DndRefusedError)) throw e
        throw new ExecutionInputError(`Row ${c.row + 1}: ${e.message}`, undefined, [{ row: c.row, missing: [], problems: [], error: e.message }])
      })
    }
  }
}

const istDate = (now: Date) => new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10)

/** The list a run came from: a list execution's, or the list row the cron started it for. */
async function listOf(run: Pick<WorkflowRunRow, 'source_ref' | 'execution_id'>): Promise<string | null> {
  const ref = run.source_ref ?? ''
  if (ref.startsWith('list:')) return ref.split(':')[1] || null
  if (!run.execution_id) return null
  const r = await outreachPool().query(`SELECT source->>'listId' AS list_id FROM workflow_executions WHERE id = $1`, [run.execution_id])
  return (r.rows[0]?.list_id as string | undefined) ?? null
}

/**
 * Nobody was at the screen to clear the number (a list or an event started the run): one bell per list, or per workflow
 * when there is no list, and IST day, not one per number. Rows typed into the start form were checked there.
 */
export async function noteUncheckedOnce(run: Pick<WorkflowRunRow, 'workflow_id' | 'source' | 'source_ref' | 'execution_id'>, now: Date): Promise<boolean> {
  try {
    const listId = await listOf(run)
    if (run.source === 'manual' && !listId) return false
    const key = `${listId ? `list:${listId}` : `workflow:${run.workflow_id}`}:${istDate(now)}`
    const { createAdminNotification } = await import('@/lib/shared/admin-notify')
    const client = await outreachPool().connect()
    try {
      await client.query('BEGIN')
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`dnd-note:${key}`])
      // Read or unread: a bell under today's key means the team was told already.
      const seen = await client.query(`SELECT 1 FROM admin_notifications WHERE type = 'outreach_dnd_unchecked' AND entity_id = $1 LIMIT 1`, [key])
      const fresh = !seen.rows.length
      if (fresh) {
        await createAdminNotification({
          type: 'outreach_dnd_unchecked',
          category: 'support',
          title: listId ? 'Numbers from a list were not called today' : 'Numbers a workflow reached were not called today',
          message: 'They are not checked against the do-not-disturb list yet. Mark a number checked on its contact page (the shop agreed to a call, or you checked it), or import the list with a dnd_status column.',
          link: listId ? '/workflows?tab=lists' : `/workflows/${run.workflow_id}`,
          entityType: 'outreach_dnd_unchecked',
          entityId: key,
          severity: 'warning',
        })
      }
      await client.query('COMMIT')
      return fresh
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {})
      throw e
    } finally {
      client.release()
    }
  } catch (e) {
    console.error('[workflow] the DND note to the team failed:', (e as Error)?.message)
    return false
  }
}

/** The dialler refused the number under the DND rule: the run ends quietly with the reason in words, no failure. */
export async function dndEnd(run: Pick<WorkflowRunRow, 'workflow_id' | 'source' | 'source_ref' | 'execution_id'>, fail: 'dnd' | 'dnd_unchecked', now: Date): Promise<NodeResult> {
  const reason = fail === 'dnd' ? LISTED_WORDS : UNCHECKED_WORDS
  currentRunLog()?.add({ level: 'warn', kind: 'node', message: reason })
  if (fail === 'dnd_unchecked') await noteUncheckedOnce(run, now)
  return { kind: 'end', outcome: fail, output: { reason }, result: { reason } }
}
