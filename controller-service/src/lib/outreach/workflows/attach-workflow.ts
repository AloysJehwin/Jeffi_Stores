import type { CallableWorkflow } from './attach'

const text = (v: unknown, max = 2000): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** Server side of compileCallAgent: the callable workflow's declared inputs as JSON Schema (the same one ai.tool_agent builds). */
export async function callableWorkflow(workflowId: string): Promise<CallableWorkflow | null> {
  const [{ childContract }, { toolParameters }, { getWorkflowRow }] = await Promise.all([import('./nodes/callable'), import('./nodes/agents'), import('./store')])
  const [wf, contract] = await Promise.all([getWorkflowRow(workflowId).catch(() => null), childContract(workflowId)])
  if (!wf || !contract) return null
  const slug = (wf.slug || wf.name || 'workflow').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'workflow'
  return { slug, description: text(wf.description || wf.name, 300), inputSchema: toolParameters(contract.inputs) }
}
