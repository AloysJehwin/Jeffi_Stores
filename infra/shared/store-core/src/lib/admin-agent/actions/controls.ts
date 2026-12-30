import { BULK_MAX, BULK_OPERATIONS } from '@/lib/admin-agent/tools/controls'
import { extraOperation } from '@/lib/admin-agent/tools/controls-extra-ops'
import { callInternalApi, type AgentAction, type ActionResult } from './shared'

// Approved bulk changes go through the Controls page's own endpoints with the approving admin's session,
// so the same owner check, value checks, before-snapshot and operation log apply as for a click on that
// page. Each runs there as a background job, listed in Controls → History, where it can be rolled back.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const failure = (r: { status: number; data: any }) =>
  (r.data && typeof r.data === 'object' && r.data.error) ||
  (typeof r.data === 'string' && r.data.trim()) ||
  `Request failed (${r.status})`

const plural = (n: number) => `${n} product${n === 1 ? '' : 's'}`

export async function bulkUpdateProducts(action: AgentAction, cookieHeader: string): Promise<ActionResult> {
  const p = action.payload ?? {}
  if (typeof p.operation !== 'string' || !(Object.hasOwn(BULK_OPERATIONS, p.operation) || extraOperation(p.operation))) {
    return { result: null, error: 'Unsupported Controls operation' }
  }
  const ids: unknown[] = Array.isArray(p.productIds) ? p.productIds : []
  if (!ids.length || ids.length > BULK_MAX || !ids.every(id => typeof id === 'string' && UUID_RE.test(id))) {
    return { result: null, error: 'Invalid product list' }
  }
  // Some extra operations clear a field with a blank value.
  if (p.value == null || (p.value === '' && !extraOperation(p.operation))) return { result: null, error: 'value missing' }
  // The body the Controls page sends.
  const r = await callInternalApi(cookieHeader, 'POST', '/api/admin/controls', {
    operation: p.operation,
    value: p.value,
    product_ids: ids,
    inherit_to_variants: p.inheritToVariants !== false,
  })
  if (!r.ok) return { result: null, error: failure(r) }
  const total = Number(r.data?.total ?? ids.length)
  const label = `${p.operationLabel ?? p.operation}${p.valueLabel ? `: ${p.valueLabel}` : ''}`
  return {
    result: {
      summary: `${label} started on ${plural(total)}. It runs in the background; Controls → History shows its progress and can roll it back.`,
      status: r.data?.status ?? 'queued',
      productCount: ids.length,
      logId: r.data?.log_id ?? null,
      href: '/admin/controls',
    },
    error: null,
  }
}

export async function rollbackBulkUpdate(action: AgentAction, cookieHeader: string): Promise<ActionResult> {
  const p = action.payload ?? {}
  if (typeof p.logId !== 'string' || !UUID_RE.test(p.logId)) return { result: null, error: 'logId missing' }
  if (Number(p.productCount) > BULK_MAX) return { result: null, error: `More than ${BULK_MAX} products: roll it back in Controls → History` }
  const r = await callInternalApi(cookieHeader, 'POST', '/api/admin/controls/rollback', { log_id: p.logId })
  if (!r.ok) return { result: null, error: failure(r) }
  const label = `${p.operationLabel ?? p.operation ?? 'operation'}${p.valueLabel ? `: ${p.valueLabel}` : ''}`
  return {
    result: {
      summary: `Rollback of "${label}" started. It runs in the background; Controls → History shows its progress.`,
      status: r.data?.status ?? 'queued',
      logId: p.logId,
      rollbackLogId: r.data?.log_id ?? null,
      href: '/admin/controls',
    },
    error: null,
  }
}
