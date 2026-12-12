import { api } from '@/components/admin/kit/core'
import type { ExecuteRequest, ExecuteResponse, ExportN8nResponse, ExpressionRequest, ExpressionResponse, ImportN8nResponse } from '@controller/lib/outreach/workflows/items/api-types'
import { WF_API } from '../types'

type Result<T> = { ok: true; data: T } | { ok: false; error: string }

/** POST …/items/execute. */
export async function executeItems(workflowId: string, req: ExecuteRequest): Promise<Result<ExecuteResponse>> {
  const r = await api<ExecuteResponse>(`${WF_API}/${workflowId}/items/execute`, { method: 'POST', json: req })
  return r.ok ? { ok: true, data: r.data } : { ok: false, error: r.data.error || 'The run failed to start' }
}

/** POST …/items/expression. */
export async function evaluateItems(workflowId: string, req: ExpressionRequest): Promise<ExpressionResponse> {
  const r = await api<ExpressionResponse>(`${WF_API}/${workflowId}/items/expression`, { method: 'POST', json: req })
  if (!r.ok) return { ok: false, error: (r.data as { error?: string }).error || 'The expression could not be evaluated' }
  return r.data
}

/** True for text that looks like an n8n workflow or a copied n8n selection: nodes with n8n types and a connections map. */
export function looksLikeN8n(text: string): unknown | null {
  if (!text || text.length > 2_000_000 || !text.trimStart().startsWith('{')) return null
  try {
    const j = JSON.parse(text) as { nodes?: { type?: unknown }[]; connections?: unknown }
    return Array.isArray(j.nodes) && j.nodes.length > 0 && j.connections && typeof j.connections === 'object' && j.nodes.every(n => typeof n?.type === 'string') ? j : null
  } catch {
    return null
  }
}

/** POST …/items/import-n8n: an n8n export as a graph to paste (nothing is saved). */
export async function importN8nJson(json: unknown): Promise<Result<ImportN8nResponse>> {
  const r = await api<ImportN8nResponse>(`${WF_API}/items/import-n8n`, { method: 'POST', json: { json } })
  return r.ok ? { ok: true, data: r.data } : { ok: false, error: r.data.error || 'The n8n workflow could not be imported' }
}

/** GET …/[id]/items/export-n8n: the draft as an n8n workflow file. */
export async function exportN8nJson(workflowId: string): Promise<Result<ExportN8nResponse>> {
  const r = await api<ExportN8nResponse>(`${WF_API}/${workflowId}/items/export-n8n`)
  return r.ok ? { ok: true, data: r.data } : { ok: false, error: r.data.error || 'The workflow could not be exported' }
}
