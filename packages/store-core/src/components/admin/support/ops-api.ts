export interface ApiResult<T = any> {
  ok: boolean
  status: number
  data: T
  error: string | null
}

const BASE = '/api/admin/support'

/** JSON fetch against the support API: never throws; `error` carries the readable message. */
export async function api<T = any>(path: string, method: 'GET' | 'POST' = 'GET', body?: unknown): Promise<ApiResult<T>> {
  try {
    const r = await fetch(`${BASE}/${path}`, { method, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' })
    const data = await r.json().catch(() => ({}))
    return { ok: r.ok, status: r.status, data, error: r.ok ? null : data?.error || (r.status === 403 ? 'You do not have permission for that' : 'Something went wrong') }
  } catch {
    return { ok: false, status: 0, data: {} as T, error: 'Network problem, try again' }
  }
}

export type SendBody =
  | { kind: 'product'; productId: string; variantId?: string | null }
  | { kind: 'document'; doc: 'invoice' | 'quotation' | 'order'; id: string }
  | { kind: 'payment_link'; orderId: string }
  | { kind: 'upi_qr'; orderId: string }
  | { kind: 'order_status'; orderId: string }

/** Send something into the chat; `windowClosed` is the 409 that only the 24 h window allows. */
export async function sendToChat(sessionId: string, body: SendBody) {
  const r = await api(`sessions/${sessionId}/send`, 'POST', body)
  const windowClosed = r.status === 409 && r.data?.code === 'window_closed'
  return { ok: r.ok, windowClosed, error: windowClosed ? 'The 24-hour window is closed. Send a template first, or wait for the customer to reply.' : r.error }
}

export const inr = (n: number | null | undefined) => `₹${Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
