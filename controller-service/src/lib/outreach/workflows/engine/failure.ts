import { outreachPool } from '../../db'
import { startRun } from '../runs'
import { getVersion, getWorkflowRow } from '../store'
import type { WorkflowRunRow } from '../types'
import { finish, log, runLog } from './state'

export const MAX_ADVANCE_ERRORS = 5

/**
 * An advance that threw: the run backs off 2, 4, 8, 16 minutes (its lease is pushed out, so the worker skips it), and the
 * fifth failure in a row fails it as engine_error. A good save resets the count. Fenced: a run another advancer took is left alone.
 */
export async function advanceFailed(run: WorkflowRunRow, e: unknown): Promise<void> {
  const n = (run.advance_errors ?? 0) + 1
  const msg = ((e as Error)?.message || 'error').slice(0, 300)
  if (n >= MAX_ADVANCE_ERRORS) {
    await runLog(run, { level: 'error', kind: 'run', message: `The run could not advance ${n} times in a row; it is failed`, data: { error: msg }, nodeId: null })
    await finish(run, 'failed', { error: `engine_error: ${msg}` })
    return
  }
  const mins = 2 ** n
  await outreachPool().query(
    `UPDATE workflow_runs SET lease_until = $2, advance_errors = $3, last_advance_error = $4, updated_at = now() WHERE id = $1 AND status IN ('running', 'waiting') AND lease_token = $5::uuid`,
    [run.id, new Date(Date.now() + mins * 60_000), n, msg, run.lease_token ?? null]
  )
  await runLog(run, { level: 'warn', kind: 'run', message: `The run could not advance (${n} of ${MAX_ADVANCE_ERRORS}); tried again in ${mins} minutes`, data: { error: msg }, nodeId: null })
}

let globalCache: { at: number; on: boolean; errorWorkflowId: string | null } | null = null

/** The platform-wide failure settings (the alert switch and the default error workflow), read at most once a minute. */
async function globalFailureSettings(): Promise<{ on: boolean; errorWorkflowId: string | null }> {
  if (globalCache && Date.now() - globalCache.at < 60_000) return globalCache
  let on = false
  let errorWorkflowId: string | null = null
  try {
    const { getGlobalSettings } = await import('../retention')
    const g = await getGlobalSettings()
    on = !!g.alertOnFailure
    errorWorkflowId = g.errorWorkflowId ?? null
  } catch {
    on = false
  }
  globalCache = { at: Date.now(), on, errorWorkflowId }
  return globalCache
}

/** The settings page saved: the next failure reads them afresh. */
export function forgetGlobalFailureSettings(): void {
  globalCache = null
}

const alertsForAll = async (): Promise<boolean> => (await globalFailureSettings()).on

/** What the error workflow's trigger carries: the failed run, its workflow, the node, the error and the last steps. */
async function errorTriggerData(run: WorkflowRunRow, wf: { id: string; name: string }): Promise<Record<string, unknown>> {
  const base = (process.env.CONTROLLER_PUBLIC_URL ?? '').replace(/\/$/, '')
  let node: Record<string, unknown> | null = run.current_node_id ? { id: run.current_node_id } : null
  let lastSteps: Record<string, unknown>[] = []
  try {
    const version = await getVersion(run.version_id)
    const n = version?.graph.nodes.find(x => x.id === run.current_node_id)
    if (n) node = { id: n.id, type: n.type, label: n.label ?? null }
  } catch {
    /* the node stays its id */
  }
  try {
    const r = await outreachPool().query(`SELECT node_id, node_type, status, port, error FROM workflow_steps WHERE run_id = $1 ORDER BY id DESC LIMIT 5`, [run.id])
    lastSteps = (r.rows as { node_id: string; node_type: string; status: string; port: string | null; error: string | null }[])
      .reverse()
      .map(s => ({ nodeId: s.node_id, type: s.node_type, status: s.status, port: s.port ?? null, error: s.error ?? null }))
  } catch {
    /* no steps to show */
  }
  const message = String(run.error ?? run.outcome ?? 'failed')
  return {
    // n8n's Error Trigger output: execution { id, url, error, lastNodeExecuted, mode } and workflow { id, name }.
    execution: { id: run.id, url: `${base}/workflows/runs/${run.id}`, retryOf: null, error: { message, stack: null }, lastNodeExecuted: (node?.label as string | null) ?? run.current_node_id ?? null, mode: run.is_test ? 'manual' : 'trigger' },
    failedRun: { id: run.id, url: `${base}/workflows/runs/${run.id}` },
    workflow: { id: wf.id, name: wf.name },
    node,
    error: run.error ?? run.outcome ?? 'failed',
    lastSteps,
    // The earlier flat keys, for error workflows already written against them.
    failedRunId: run.id,
    workflowId: wf.id,
    nodeId: run.current_node_id,
    failedWorkflowId: wf.id,
    failedWorkflowName: wf.name,
    failedNodeId: run.current_node_id,
    outcome: run.outcome,
  }
}

/** A failed run: the bell (per workflow, or for all) and the workflow's error workflow. Never throws. */
export async function onFailure(run: WorkflowRunRow): Promise<void> {
  try {
    const wf = await getWorkflowRow(run.workflow_id)
    if (!wf) return
    const s = wf.settings ?? {}
    // A dry run raises no bell; its error workflow runs dry too.
    if (!run.is_dry && (s.alertOnFailure || run.error?.startsWith('engine_error:') || (await alertsForAll()))) {
      const { createAdminNotification } = await import('@/lib/shared/admin-notify')
      // One unread alert per workflow (createAdminNotification dedupes on entity), so a burst of failures is one bell.
      await createAdminNotification({
        type: 'workflow_run_failed',
        category: 'support',
        title: `Workflow failed: ${wf.name}`.slice(0, 200),
        message: String(run.error ?? run.outcome ?? 'failed').slice(0, 300),
        link: `/workflows/runs/${run.id}`,
        entityType: 'workflow',
        entityId: wf.id,
        severity: 'warning',
      })
      await runLog(run, { kind: 'run', message: 'Failure alert raised', nodeId: null })
    }
    // An error workflow's own failure (it was started as 'error:<run>', or its trigger is the error trigger) never starts another.
    const isErrorRun = run.source_ref?.startsWith('error:') || run.context?.trigger?.kind === 'trigger.error' || run.context?.trigger?.kind === 'core.errorTrigger'
    const errorWorkflowId = s.errorWorkflowId || (await globalFailureSettings()).errorWorkflowId
    if (errorWorkflowId && errorWorkflowId !== wf.id && !isErrorRun) {
      const triggerData = await errorTriggerData(run, wf)
      const start = (subject: { type: 'contact'; id: string } | { type: 'none' }) =>
        startRun({ workflowId: errorWorkflowId, subject, source: 'event', sourceRef: `error:${run.id}`, triggerData, dry: !!run.is_dry, startTypes: ['core.errorTrigger', 'trigger.error'] })
      let r = await start(run.subject_type === 'contact' && run.subject_id ? { type: 'contact', id: run.subject_id } : { type: 'none' })
      // The contact may be opted out: the error workflow still runs, for no subject.
      if ('skipped' in r && run.subject_type === 'contact' && ['opted_out', 'not_test_number', 'no_contact'].includes(r.skipped)) r = await start({ type: 'none' })
      await runLog(run, {
        level: 'run' in r ? 'info' : 'warn',
        kind: 'event',
        message: 'run' in r ? `Event out: error workflow started (${r.run.id})` : `Error workflow not started: ${r.skipped}`,
        data: 'run' in r ? { runId: r.run.id, workflowId: errorWorkflowId } : { skipped: r.skipped, workflowId: errorWorkflowId },
        nodeId: null,
      })
    }
  } catch (e) {
    log(`after-failure steps for run ${run.id} failed`, e)
  }
}
