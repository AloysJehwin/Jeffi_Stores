import type { BenchPayload } from '@/lib/packing/sessions'
import type { PackageInput } from '@/lib/packing/packages'

export type { BenchPayload, PackageInput }

export interface ApiResult<T = any> {
  ok: boolean
  status: number
  data: T
  error: string | null
}

/** fetch + JSON with one error shape; never throws. */
export async function call<T = any>(url: string, init?: RequestInit & { json?: unknown }): Promise<ApiResult<T>> {
  try {
    const { json, ...rest } = init ?? {}
    const res = await fetch(url, json === undefined ? rest : { ...rest, headers: { 'Content-Type': 'application/json', ...(rest.headers ?? {}) }, body: JSON.stringify(json) })
    const data = (await res.json().catch(() => ({}))) as any
    return { ok: res.ok, status: res.status, data, error: res.ok ? null : data?.error ?? `Error ${res.status}` }
  } catch (e) {
    return { ok: false, status: 0, data: {} as T, error: (e as Error).message }
  }
}

const P = '/api/admin/packing'
export const packingUrl = {
  queue: (wh: string) => `${P}/queue?warehouseId=${wh}`,
  pickList: (wh: string) => `${P}/pick-list?warehouseId=${wh}`,
  dispatch: (wh: string) => `${P}/dispatch?warehouseId=${wh}`,
  holds: (wh: string) => `${P}/holds?warehouseId=${wh}`,
  sessions: `${P}/sessions`,
  session: (id: string) => `${P}/sessions/${id}`,
  events: (id: string) => `${P}/sessions/${id}/events`,
  undo: (id: string, ev: string) => `${P}/sessions/${id}/events/${ev}/undo`,
  packages: (id: string) => `${P}/sessions/${id}/packages`,
  photos: (id: string) => `${P}/sessions/${id}/photos`,
  hold: (id: string) => `${P}/sessions/${id}/hold`,
  seal: (id: string) => `${P}/sessions/${id}/seal`,
  book: (id: string) => `${P}/sessions/${id}/book`,
  stage: (id: string) => `${P}/sessions/${id}/stage`,
  reassign: (id: string) => `${P}/sessions/${id}/reassign`,
}

export const printUrl = {
  slip: (orderId: string) => `/api/admin/packing-slips/${orderId}?inline=1`,
  invoice: (orderId: string) => `/api/orders/${orderId}/invoice`,
  label: (orderId: string) => `/api/admin/orders/${orderId}/shipping-label?size=4R&print=1`,
}

/** The same PATCH the order page uses; the server deducts stock, numbers the invoice and notifies. */
export function moveOrder(orderId: string, status: 'processing' | 'shipped', assignments?: BenchPayload['assignments']) {
  const body: Record<string, unknown> = { status }
  if (assignments?.batch_assignments.length) body.batch_assignments = assignments.batch_assignments
  if (assignments?.serial_assignments.length) body.serial_assignments = assignments.serial_assignments
  return call(`/api/orders/${orderId}`, { method: 'PATCH', json: body })
}

export const ageLabel = (min: number) => (min < 60 ? `${min}m` : min < 1440 ? `${Math.floor(min / 60)}h` : `${Math.floor(min / 1440)}d`)
export const gramsLabel = (g: number | null | undefined) => (g ? (g >= 1000 ? `${(g / 1000).toFixed(g % 1000 === 0 ? 0 : 2)} kg` : `${g} g`) : '')
