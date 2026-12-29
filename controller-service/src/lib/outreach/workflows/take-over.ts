import { recordEvent } from '../events'
import { buildTemplateGraph, getWorkflowRow, updateDraft, WorkflowError } from './store'
import { takeOver, templateOf, type TakeOverSummary } from './template-update'
import { getWorkflowTemplate } from './templates'
import type { GraphValidation, WorkflowActor, WorkflowGraph } from './types'

export interface TakeOverInfo {
  /** Null when the workflow was not made from a template. */
  template: { key: string; name: string } | null
  summary: TakeOverSummary | null
  /** The draft revision it was worked out on: pass it back to make the draft. */
  rev: number | null
}

async function plan(id: string) {
  const wf = await getWorkflowRow(id)
  if (!wf) throw new WorkflowError('Workflow not found', 404)
  const own = wf.draft_graph as WorkflowGraph
  const key = templateOf(own)
  const template = key ? getWorkflowTemplate(key) : null
  const next = key ? await buildTemplateGraph(key) : null
  return { wf, own, template, next }
}

/** What taking over the template's current version would change in the draft. */
export async function takeOverPreview(id: string): Promise<TakeOverInfo> {
  const { wf, own, template, next } = await plan(id)
  if (!template || !next) return { template: null, summary: null, rev: wf.draft_rev }
  return { template: { key: template.key, name: template.name }, summary: takeOver(own, next).summary, rev: wf.draft_rev }
}

/** Makes the draft from the template's current version, keeping what is the workflow's own. Publishing is a separate step. */
export async function takeOverApply(id: string, actor: WorkflowActor, opts: { rev?: number } = {}): Promise<{ summary: TakeOverSummary; validation: GraphValidation; workflow: Awaited<ReturnType<typeof updateDraft>>['workflow'] }> {
  const { own, template, next } = await plan(id)
  if (!template || !next) throw new WorkflowError('This workflow was not made from a template', 409)
  const { graph, summary } = takeOver(own, next)
  if (summary.same) throw new WorkflowError('The draft already matches the template', 409)
  const out = await updateDraft(id, { graph }, actor, typeof opts.rev === 'number' ? { rev: opts.rev } : {})
  await recordEvent(null, 'workflow_template_taken_over', { actor: actor.label, data: { workflowId: id, template: template.key, newSteps: summary.newSteps.length, changedSteps: summary.changedSteps.length } })
  return { summary, ...out }
}
