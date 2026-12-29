import 'server-only'
import { outreachPool } from '../db'
import { mailValues } from '../shops/call-values'
import { startRow } from '../shops/start-form'
import { shopsByIds } from '../shops/store'
import { createExecution } from '../workflows/executions'
import { subjectInput, workflowInputs, type WorkflowInput } from '../workflows/inputs'
import { OPEN_RUN_STATUSES, type WorkflowActor, type WorkflowGraph } from '../workflows/types'
import { mayWrite, type MailWorkflow } from './model'
import { MailsError } from './threads'

// Starts a workflow that writes to businesses for shops of the list. It only writes drafts: each waits for a person.

const WRITES = JSON.stringify({ nodes: [{ type: 'email.outreach' }] })

/** Published ones that take an address. One about a phone number is left out: its runs make contacts, which are dialled. */
async function writing(): Promise<(MailWorkflow & { inputs: WorkflowInput[] })[]> {
  const r = await outreachPool().query(
    `SELECT w.id, w.name, v.graph FROM workflows w JOIN workflow_versions v ON v.id = w.current_version_id
      WHERE w.scope = 'outreach' AND w.archived_at IS NULL AND v.graph @> $1::jsonb ORDER BY w.updated_at DESC`,
    [WRITES]
  )
  return (r.rows as { id: string; name: string; graph: WorkflowGraph }[])
    .filter(w => !subjectInput(w.graph))
    .map(w => ({ id: w.id, name: w.name, inputs: workflowInputs(w.graph) }))
    .filter(w => w.inputs.some(i => i.name === 'email'))
}

export const mailWorkflows = async (): Promise<MailWorkflow[]> => (await writing()).map(({ id, name }) => ({ id, name }))

/** Shops a workflow is at already: about to start, or under way. */
async function underWay(ids: string[]): Promise<Set<string>> {
  const r = await outreachPool().query(
    `SELECT x->>'shop' AS shop FROM workflow_executions e CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.inputs) = 'array' THEN e.inputs ELSE '[]'::jsonb END) x
      WHERE e.mode = 'production' AND e.status IN ('scheduled', 'starting') AND x->>'shop' = ANY($1::text[])
     UNION SELECT context->'trigger'->'data'->>'shop' FROM workflow_runs WHERE NOT is_test AND status = ANY($2::text[]) AND context->'trigger'->'data'->>'shop' = ANY($1::text[])`,
    [ids, OPEN_RUN_STATUSES]
  )
  return new Set((r.rows as { shop: string }[]).map(x => x.shop))
}

/** How many it was started for; the others got a mail before, are off the list or wait for somebody to look at their page. */
export async function writeToShops(workflowId: string, shopIds: string[], actor: WorkflowActor): Promise<{ started: number; left: number }> {
  const flow = (await writing()).find(w => w.id === workflowId)
  if (!flow) throw new MailsError('no_workflow')
  const [shops, busy] = await Promise.all([shopsByIds(shopIds), underWay(shopIds)])
  const rows = shops.filter(s => mayWrite(s) && !busy.has(s.id)).map(s => startRow(flow.inputs, mailValues(s)))
  if (!rows.length) throw new MailsError('nobody')
  await createExecution({ workflowId, mode: 'production', source: { kind: 'rows', rows } }, actor)
  return { started: rows.length, left: new Set(shopIds).size - rows.length }
}
