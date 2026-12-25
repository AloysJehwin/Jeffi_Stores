import 'server-only'
import { query, queryOne } from '@/lib/shared/db'
import { hasScope } from '@/lib/auth/scopes'
import { getSiteControls } from '@/lib/catalog/site-controls'
import {
  MANUAL_METHODS_KEY,
  MANUAL_MODE,
  MAX_MANUAL_METHODS,
  methodProblem,
  normalizeMethod,
  parseManualMethods,
  publicManualMethod,
  readMethodCopy,
  usableManualMethods,
  type ManualMethod,
  type MethodProblem,
  type PublicManualMethod,
} from './catalog'

/** What checkout offers now: the switch on, each method on and complete. */
export async function getPublicManualMethods(): Promise<PublicManualMethod[]> {
  const c = await getSiteControls()
  if (!c.flags.manualPaymentsEnabled) return []
  return usableManualMethods(c.manualMethods ?? []).map(publicManualMethod)
}

/** A method by id, on or off: an unpaid order keeps showing where to pay. */
export async function storedManualMethod(id: string): Promise<ManualMethod | null> {
  const res = await query<{ value: string | null }>(`SELECT value FROM site_settings WHERE key = $1`, [MANUAL_METHODS_KEY])
  return parseManualMethods(res.rows?.[0]?.value).find(m => m.id === id) ?? null
}

/** Where an order pays: the method as the owner has it now, else the copy the order kept when it was placed. */
export async function orderManualMethod(orderId: string): Promise<PublicManualMethod | null> {
  const row = await queryOne<{ gateway_response: { method?: unknown } | null }>(
    `SELECT gateway_response FROM payments WHERE order_id = $1 AND payment_gateway = $2 ORDER BY created_at DESC LIMIT 1`,
    [orderId, MANUAL_MODE]
  )
  const copy = readMethodCopy(row?.gateway_response?.method)
  if (!copy) return null
  const live = await storedManualMethod(copy.id).catch(() => null)
  return live ? publicManualMethod(live) : copy
}

/** The name and city a Pix or PayNow code carries when the owner typed no holder: the store's legal name, else its name. */
export async function storePayee(): Promise<{ name: string; city: string }> {
  const res = await query<{ key: string; value: string | null }>(
    `SELECT key, value FROM site_settings WHERE key IN ('business_legal_name', 'business_name', 'business_city')`
  )
  const v = (k: string) => res.rows?.find(r => r.key === k)?.value?.trim() ?? ''
  return { name: v('business_legal_name') || v('business_name'), city: v('business_city') }
}

export type ManualMethodsRefusal = 'owner' | 'invalid' | 'tooMany' | MethodProblem

// Where the money goes: changing any of these (or adding a method) is the owner's call.
const payTo = (m: ManualMethod) => JSON.stringify([m.type, m.payee, m.link, m.qrUrl, m.instructions])

/**
 * Only the owner (credentials:write) adds a method or changes its payee, link, QR or instructions; naming, order,
 * on/off and the proof requirements are any settings writer's. A method that is on must be complete.
 * Replaces the value with the normalised list.
 */
export async function manualMethodsRefusal(updates: Array<{ key: string; value: unknown }>, admin: { role: string; scopes: string[] }): Promise<ManualMethodsRefusal | null> {
  const u = updates.find(x => x.key === MANUAL_METHODS_KEY)
  if (!u) return null
  let raw: unknown
  try {
    raw = typeof u.value === 'string' ? JSON.parse(u.value) : u.value
  } catch {
    return 'invalid'
  }
  if (!Array.isArray(raw)) return 'invalid'
  if (raw.length > MAX_MANUAL_METHODS) return 'tooMany'
  const next = raw.map(normalizeMethod)
  if (next.some(m => !m)) return 'invalid'
  const list = next as ManualMethod[]
  if (new Set(list.map(m => m.id)).size !== list.length) return 'invalid'
  for (const m of list) {
    const problem = m.enabled ? methodProblem(m) : null
    if (problem) return problem
  }
  const res = await query<{ value: string | null }>(`SELECT value FROM site_settings WHERE key = $1`, [MANUAL_METHODS_KEY])
  const now = new Map(parseManualMethods(res.rows?.[0]?.value).map(m => [m.id, m]))
  const moved = list.some(m => {
    const was = now.get(m.id)
    return !was || payTo(was) !== payTo(m)
  })
  if (moved && !hasScope(admin.role, admin.scopes, 'credentials:write')) return 'owner'
  u.value = JSON.stringify(list)
  return null
}
