// Execute Workflow in a durable run: the child is a run of its own (linked by parent_run_id), started and advanced now.
// Waiting for it returns its last node's items; a child that parks (waits) cannot be waited on in the same step.

import { randomUUID } from 'node:crypto'
import { outreachPool } from '../../db'
import { startRun } from '../runs'
import { getWorkflowRow } from '../store'
import { snapshotDraftForTest } from '../test-version'
import type { WorkflowRunRow } from '../types'
import { NodeError } from './errors'
import type { Item, ItemsState, NodeRun } from './types'

async function lastItems(runId: string): Promise<Item[]> {
  const st = await outreachPool().query(`SELECT data FROM workflow_run_data WHERE run_id = $1 AND key = '__state'`, [runId])
  const last = (st.rows[0]?.data as ItemsState | undefined)?.lastNode
  if (!last) {
    const r = await outreachPool().query(`SELECT context->'result' AS result FROM workflow_runs WHERE id = $1`, [runId])
    return [{ json: (r.rows[0]?.result as Record<string, unknown>) ?? {} }]
  }
  const r = await outreachPool().query(`SELECT data FROM workflow_run_data WHERE run_id = $1 AND key = $2 ORDER BY run_index DESC LIMIT 1`, [runId, last])
  const nr = r.rows[0]?.data as NodeRun | undefined
  return nr?.output.find(o => o.length) ?? []
}

export async function runChild(parent: WorkflowRunRow, workflowId: string, items: Item[], wait: boolean): Promise<Item[] | null> {
  const wf = await getWorkflowRow(workflowId)
  if (!wf) throw new NodeError(`Workflow ${workflowId} not found`)
  let versionId: string | undefined
  if (!wf.current_version_id) {
    if (!parent.is_test) throw new NodeError(`"${wf.name}" is not published`)
    versionId = (await snapshotDraftForTest(wf.id, { id: null, label: `workflow:${parent.workflow_id}` })).versionId
  }
  const r = await startRun({
    workflowId: wf.id,
    subject: parent.subject_id ? { type: 'contact', id: parent.subject_id } : { type: 'none' },
    source: parent.is_test ? 'test' : 'event',
    sourceRef: `sub:${parent.id}:${randomUUID()}`,
    triggerData: { items: items.map(i => i.json) },
    parentRunId: parent.id,
    // n8n starts a sub-workflow at its "When Executed by Another Workflow" trigger.
    startTypes: ['core.executeWorkflowTrigger', 'trigger.workflow'],
    isTest: !!parent.is_test,
    dry: !!parent.is_dry,
    ...(versionId ? { versionId } : {}),
  })
  if ('skipped' in r) throw new NodeError(`"${wf.name}" did not start: ${r.skipped}`)
  if (!wait) return null
  const s = await outreachPool().query(`SELECT status, error FROM workflow_runs WHERE id = $1`, [r.run.id])
  const row = s.rows[0]
  if (row?.status === 'completed') return lastItems(r.run.id)
  if (row?.status === 'failed') throw new NodeError(`Sub-workflow "${wf.name}" failed: ${row.error ?? 'error'}`)
  throw new NodeError(`Sub-workflow "${wf.name}" is still ${row?.status ?? 'running'}`, { description: 'It waits on something, so its result is not ready in this step. Turn off "Wait for sub-workflow completion" to let it run on its own.' })
}
