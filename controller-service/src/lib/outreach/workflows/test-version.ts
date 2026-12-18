import { TOOL_NAMES } from '../agent/catalog'
import { outreachPool } from '../db'
import { getWorkflowRow, WorkflowError } from './store'
import { templateSlots } from './template-slots'
import { validateGraph } from './validate'
import type { WorkflowActor } from './types'

// A test runs the current draft without publishing: the draft is frozen as a workflow_versions row with a negative
// version (-1, -2, ...), which version lists and publish numbering ignore.

/** The draft as a test version. Throws 409 with the issues when the draft does not validate. */
export async function snapshotDraftForTest(workflowId: string, actor: WorkflowActor): Promise<{ versionId: string; version: number }> {
  const wf = await getWorkflowRow(workflowId)
  if (!wf) throw new WorkflowError('Workflow not found', 404)
  const validation = validateGraph(wf.draft_graph, { toolNames: TOOL_NAMES, templates: await templateSlots() })
  if (!validation.ok) throw new WorkflowError('Fix the problems in the workflow before testing it', 409, validation)
  const client = await outreachPool().connect()
  try {
    await client.query('BEGIN')
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`workflow-test-version:${workflowId}`])
    const r = await client.query(
      `INSERT INTO workflow_versions (workflow_id, version, graph, validation, created_by, note)
       VALUES ($1, (SELECT COALESCE(MIN(version) FILTER (WHERE version < 0), 0) - 1 FROM workflow_versions WHERE workflow_id = $1), $2, $3, $4, 'Draft test')
       RETURNING id, version`,
      [workflowId, JSON.stringify(wf.draft_graph), JSON.stringify(validation), actor.id ?? actor.label]
    )
    await client.query('COMMIT')
    return { versionId: r.rows[0].id as string, version: Number(r.rows[0].version) }
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}
