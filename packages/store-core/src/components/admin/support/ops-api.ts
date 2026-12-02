import { createContext, useContext, useMemo } from 'react'

export interface ApiResult<T = any> {
  ok: boolean
  status: number
  data: T
  error: string | null
}

/** Where the chat APIs live: Support (`sessions/<id>/…`) or the WhatsApp page (`chats/<id>/…`). */
export interface OpsApiConfig {
  base: string
  chats: string
}
export const SUPPORT_API: OpsApiConfig = { base: '/api/admin/support', chats: 'sessions' }
export const WHATSAPP_API: OpsApiConfig = { base: '/api/admin/whatsapp', chats: 'chats' }

const OpsApiContext = createContext<OpsApiConfig>(SUPPORT_API)
/** Wrap a panel in <OpsApiProvider value={WHATSAPP_API}> to point its calls at the WhatsApp page's API. */
export const OpsApiProvider = OpsApiContext.Provider

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

/** The API bound to the nearest provider: `path` is relative to the base, `sessions/<id>/…` is mapped to its chats segment. */
export function useOpsApi() {
  const cfg = useContext(OpsApiContext)
  return useMemo(() => makeOpsApi(cfg), [cfg])
}

export function makeOpsApi(cfg: OpsApiConfig) {
  const url = (path: string) => `${cfg.base}/${path.replace(/^sessions\//, `${cfg.chats}/`)}`
  const call = <T = any>(path: string, method: Method = 'GET', body?: unknown) => request<T>(url(path), method, body)
  return {
    cfg,
    api: call,
    sendToChat: async (sessionId: string, body: SendBody) => windowAware(await call(`sessions/${sessionId}/send`, 'POST', body)),
  }
}

/** JSON fetch against the support API: never throws; `error` carries the readable message. */
export async function api<T = any>(path: string, method: Method = 'GET', body?: unknown): Promise<ApiResult<T>> {
  return request<T>(`${SUPPORT_API.base}/${path}`, method, body)
}

async function request<T = any>(url: string, method: Method, body?: unknown): Promise<ApiResult<T>> {
  try {
    const r = await fetch(url, { method, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' })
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
  return windowAware(await api(`sessions/${sessionId}/send`, 'POST', body))
}

function windowAware(r: ApiResult) {
  const windowClosed = r.status === 409 && r.data?.code === 'window_closed'
  return { ok: r.ok, windowClosed, error: windowClosed ? 'The 24-hour window is closed. Send a template first, or wait for the customer to reply.' : r.error }
}

export const inr = (n: number | null | undefined) => `₹${Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
