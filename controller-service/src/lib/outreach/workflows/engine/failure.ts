import { outreachPool } from '../../db'
import { startRun } from '../runs'
import { getWorkflowRow } from '../store'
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

let globalAlert: { at: number; on: boolean } | null = null

/** The platform-wide "alert on every failure" switch, read at most once a minute. */
async function alertsForAll(): Promise<boolean> {
  if (globalAlert && Date.now() - globalAlert.at < 60_000) return globalAlert.on
  let on = false
  try {
    const { getGlobalSettings } = await import('../retention')
    on = !!(await getGlobalSettings()).alertOnFailure
  } catch {
    on = false
  }
  globalAlert = { at: Date.now(), on }
  return on
}

/** A failed run: the bell (per workflow, or for all) and the workflow's error workflow. Never throws. */
export async function onFailure(run: WorkflowRunRow): Promise<void> {
  try {
    const wf = await getWorkflowRow(run.workflow_id)
    if (!wf) return
    const s = wf.settings ?? {}
    if (s.alertOnFailure || run.error?.startsWith('engine_error:') || (await alertsForAll())) {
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
    if (s.errorWorkflowId && s.errorWorkflowId !== wf.id && !run.source_ref?.startsWith('error:')) {
      const subject = run.subject_type === 'contact' && run.subject_id ? { type: 'contact' as const, id: run.subject_id } : { type: 'none' as const, id: null }
      const r = await startRun({
        workflowId: s.errorWorkflowId,
        subject,
        source: 'event',
        sourceRef: `error:${run.id}`,
        triggerData: { failedRunId: run.id, workflowId: wf.id, nodeId: run.current_node_id, error: run.error, failedWorkflowId: wf.id, failedWorkflowName: wf.name, failedNodeId: run.current_node_id, outcome: run.outcome },
      })
      await runLog(run, {
        level: 'run' in r ? 'info' : 'warn',
        kind: 'event',
        message: 'run' in r ? `Event out: error workflow started (${r.run.id})` : `Error workflow not started: ${r.skipped}`,
        data: 'run' in r ? { runId: r.run.id, workflowId: s.errorWorkflowId } : { skipped: r.skipped, workflowId: s.errorWorkflowId },
        nodeId: null,
      })
    }
  } catch (e) {
    log(`after-failure steps for run ${run.id} failed`, e)
  }
}
