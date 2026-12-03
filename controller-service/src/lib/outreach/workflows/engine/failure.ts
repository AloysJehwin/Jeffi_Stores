import { startRun } from '../runs'
import { getWorkflowRow } from '../store'
import type { WorkflowRunRow } from '../types'
import { log, runLog } from './state'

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
    if (s.alertOnFailure || (await alertsForAll())) {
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
    if (s.errorWorkflowId && s.errorWorkflowId !== wf.id && !run.source_ref?.startsWith('error:') && run.subject_type === 'contact' && run.subject_id) {
      const r = await startRun({
        workflowId: s.errorWorkflowId,
        subject: { type: 'contact', id: run.subject_id },
        source: 'event',
        sourceRef: `error:${run.id}`,
        triggerData: { failedRunId: run.id, failedWorkflowId: wf.id, failedWorkflowName: wf.name, failedNodeId: run.current_node_id, error: run.error, outcome: run.outcome },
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
