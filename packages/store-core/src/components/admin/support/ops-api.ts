import { createContext, useCallback, useContext, useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { signed } from '@/components/admin/kit/format'
import { askedPrice } from '@/lib/catalog/asked-price'
import type { CatalogMatch } from '@/lib/support/inbox-types'

type Translator = ReturnType<typeof useTranslations<'admin.customers'>>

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
  const t = useTranslations('admin.customers')
  return useMemo(() => makeOpsApi(cfg, t), [cfg, t])
}

/** Without a translator the fallback error messages are English. */
export function makeOpsApi(cfg: OpsApiConfig, t?: Translator) {
  const url = (path: string) => `${cfg.base}/${path.replace(/^sessions\//, `${cfg.chats}/`)}`
  const call = <T = any>(path: string, method: Method = 'GET', body?: unknown) => request<T>(url(path), method, body, t)
  return {
    cfg,
    api: call,
    sendToChat: async (sessionId: string, body: SendBody) => windowAware(await call(`sessions/${sessionId}/send`, 'POST', body), t),
  }
}

/** JSON fetch against the support API: never throws; `error` carries the readable message. */
export async function api<T = any>(path: string, method: Method = 'GET', body?: unknown): Promise<ApiResult<T>> {
  return request<T>(`${SUPPORT_API.base}/${path}`, method, body)
}

async function request<T = any>(url: string, method: Method, body?: unknown, t?: Translator): Promise<ApiResult<T>> {
  try {
    const r = await fetch(url, { method, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' })
    const data = await r.json().catch(() => ({}))
    return { ok: r.ok, status: r.status, data, error: r.ok ? null : data?.error || (r.status === 403 ? (t ? t('support.errors.forbidden') : 'You do not have permission for that') : t ? t('support.errors.generic') : 'Something went wrong') }
  } catch {
    return { ok: false, status: 0, data: {} as T, error: t ? t('support.errors.network') : 'Network problem, try again' }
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

function windowAware(r: ApiResult, t?: Translator) {
  const windowClosed = r.status === 409 && r.data?.code === 'window_closed'
  return { ok: r.ok, windowClosed, error: windowClosed ? (t ? t('support.errors.windowClosed') : 'The 24-hour window is closed. Send a template first, or wait for the customer to reply.') : r.error }
}

/** An amount in `currency` (rupees by default), up to two decimals. */
export const moneyText = (n: number | null | undefined, currency?: string) => signed(Number(n ?? 0), currency)

/** moneyText in this store's currency. */
export function useMoneyText() {
  const currency = useStoreConfig().region?.currency
  return useCallback((n: number | null | undefined) => moneyText(n, currency), [currency])
}

/** The price a message to the customer will say for a product: "₹236 / box", "From ₹100". */
export function useAskedText() {
  const money = useMoneyText()
  const t = useTranslations('admin.kit')
  return (m: CatalogMatch) => askedPrice(m.asked ?? { price: m.price }, money, t('abroad.fromPrice', { price: '{price}' }))
}
