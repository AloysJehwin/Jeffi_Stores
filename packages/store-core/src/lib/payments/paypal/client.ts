// PayPal's REST API with plain fetch, written against PayPal's own OpenAPI descriptions (Orders v2, Payments v2,
// Webhooks v1) and its authentication page. The client ID and secret are the store's own; nothing falls back to a
// platform account. The access token is kept in memory until shortly before it runs out, and asked again once after a 401.
import 'server-only'
import { createHash } from 'crypto'
import { paypalApiBase, type PaypalMode } from './mode'

export interface PaypalCreds {
  clientId: string
  secret: string
  mode: Exclude<PaypalMode, 'off'>
}

export class PaypalError extends Error {
  constructor(message: string, public status: number, public code?: string, public issue?: string, public debugId?: string) {
    super(message)
    this.name = 'PaypalError'
  }
}

export interface PaypalMoney {
  currency_code: string
  value: string
}
export interface PaypalCapture {
  id: string
  status: 'COMPLETED' | 'DECLINED' | 'PARTIALLY_REFUNDED' | 'PENDING' | 'REFUNDED' | 'FAILED'
  status_details?: { reason?: string }
  amount?: PaypalMoney
  custom_id?: string
  supplementary_data?: { related_ids?: { order_id?: string } }
}
export interface PaypalOrder {
  id: string
  status: 'CREATED' | 'SAVED' | 'APPROVED' | 'VOIDED' | 'COMPLETED' | 'PAYER_ACTION_REQUIRED'
  purchase_units?: { custom_id?: string; amount?: PaypalMoney; payments?: { captures?: PaypalCapture[] } }[]
  links?: { href: string; rel: string; method?: string }[]
}
export interface PaypalRefund {
  id: string
  status: 'CANCELLED' | 'FAILED' | 'PENDING' | 'COMPLETED'
  amount?: PaypalMoney
  custom_id?: string
  invoice_id?: string
  links?: { href: string; rel: string }[]
}

type Fetch = typeof fetch
interface Opts {
  requestId?: string
  representation?: boolean
  fetchImpl?: Fetch
  timeoutMs?: number
  /** A body sent exactly as given (verify-webhook-signature carries the event byte for byte). */
  rawBody?: string
}

const tokens = new Map<string, { token: string; until: number }>()
const tokenKey = (c: PaypalCreds) => createHash('sha256').update(`${c.mode}\n${c.clientId}\n${c.secret}`).digest('hex')

/** Drops every kept token (tests). */
export const forgetPaypalTokens = () => tokens.clear()

async function readError(res: Response): Promise<PaypalError> {
  const d: any = await res.json().catch(() => ({}))
  const issue = Array.isArray(d?.details) ? d.details[0]?.issue : undefined
  const message = d?.message || d?.error_description || d?.error || `PayPal answered ${res.status}`
  return new PaypalError(String(message), res.status, d?.name || d?.error, issue, d?.debug_id)
}

async function accessToken(c: PaypalCreds, fetchImpl: Fetch, timeoutMs: number): Promise<string> {
  const k = tokenKey(c)
  const hit = tokens.get(k)
  if (hit && hit.until > Date.now()) return hit.token
  const res = await fetchImpl(`${paypalApiBase(c.mode)}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${c.clientId}:${c.secret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw await readError(res)
  const d: any = await res.json()
  if (typeof d?.access_token !== 'string') throw new PaypalError('PayPal sent no access token', 502)
  // Kept until a minute before PayPal says it runs out.
  const life = Math.max(30, Number(d.expires_in) || 0) * 1000
  tokens.set(k, { token: d.access_token, until: Date.now() + Math.max(15_000, life - 60_000) })
  return d.access_token
}

export async function paypalRequest<T = any>(c: PaypalCreds, method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown, opts: Opts = {}): Promise<T> {
  const fetchImpl = opts.fetchImpl ?? fetch
  const timeoutMs = opts.timeoutMs ?? 20_000
  const payload = opts.rawBody ?? (body === undefined ? undefined : JSON.stringify(body))
  const send = async (token: string) => {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
    if (payload !== undefined) headers['Content-Type'] = 'application/json'
    if (opts.requestId) headers['PayPal-Request-Id'] = opts.requestId
    if (opts.representation) headers.Prefer = 'return=representation'
    return fetchImpl(`${paypalApiBase(c.mode)}${path}`, { method, headers, body: payload, signal: AbortSignal.timeout(timeoutMs) })
  }
  let res = await send(await accessToken(c, fetchImpl, timeoutMs))
  if (res.status === 401) {
    // A token PayPal no longer takes: asked again once.
    tokens.delete(tokenKey(c))
    res = await send(await accessToken(c, fetchImpl, timeoutMs))
  }
  if (!res.ok) throw await readError(res)
  if (res.status === 204) return undefined as T
  return (await res.json().catch(() => ({}))) as T
}

/** Whether PayPal takes the client ID and secret, against the host of the switch's mode only. */
export async function testPaypalKeys(c: PaypalCreds, fetchImpl?: Fetch): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  try {
    tokens.delete(tokenKey(c))
    await accessToken(c, fetchImpl ?? fetch, 15_000)
    return { ok: true }
  } catch (e) {
    const err = e instanceof PaypalError ? e : new PaypalError((e as Error)?.message || 'PayPal could not be reached', 502)
    return { ok: false, status: err.status, message: err.message }
  }
}

export interface NewPaypalOrder {
  value: string
  currency: string
  brandName: string
  locale: string | null
  returnUrl: string
  cancelUrl: string
  customId: string
  description: string
}

/** One purchase unit, captured at once, nothing to ship, "Pay now" on PayPal's page. */
export function createPaypalOrder(c: PaypalCreds, o: NewPaypalOrder, requestId: string, fetchImpl?: Fetch): Promise<PaypalOrder> {
  const experience: Record<string, string> = {
    brand_name: o.brandName.slice(0, 127),
    shipping_preference: 'NO_SHIPPING',
    user_action: 'PAY_NOW',
    return_url: o.returnUrl,
    cancel_url: o.cancelUrl,
  }
  if (o.locale) experience.locale = o.locale
  return paypalRequest<PaypalOrder>(
    c,
    'POST',
    '/v2/checkout/orders',
    {
      intent: 'CAPTURE',
      purchase_units: [{ custom_id: o.customId.slice(0, 255), description: o.description.slice(0, 127), amount: { currency_code: o.currency, value: o.value } }],
      payment_source: { paypal: { experience_context: experience } },
    },
    { requestId, representation: true, fetchImpl }
  )
}

/** Where the shopper approves: payer-action for a payment_source order, approve for an older one. */
export const approveLink = (o: PaypalOrder): string | null => o.links?.find(l => l.rel === 'payer-action' || l.rel === 'approve')?.href ?? null

export const capturePaypalOrder = (c: PaypalCreds, orderId: string, requestId: string, fetchImpl?: Fetch) =>
  paypalRequest<PaypalOrder>(c, 'POST', `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {}, { requestId, representation: true, fetchImpl })

export const getPaypalOrder = (c: PaypalCreds, orderId: string, fetchImpl?: Fetch) =>
  paypalRequest<PaypalOrder>(c, 'GET', `/v2/checkout/orders/${encodeURIComponent(orderId)}`, undefined, { fetchImpl })

/** The order's first capture, if PayPal made one. */
export const captureOf = (o: PaypalOrder | null | undefined): PaypalCapture | null => o?.purchase_units?.[0]?.payments?.captures?.[0] ?? null

export const refundPaypalCapture = (c: PaypalCreds, captureId: string, amount: PaypalMoney, customId: string, requestId: string, fetchImpl?: Fetch) =>
  paypalRequest<PaypalRefund>(c, 'POST', `/v2/payments/captures/${encodeURIComponent(captureId)}/refund`, { amount, custom_id: customId.slice(0, 127) }, { requestId, representation: true, fetchImpl })

export const createPaypalWebhook = (c: PaypalCreds, url: string, events: readonly string[], fetchImpl?: Fetch) =>
  paypalRequest<{ id: string; url: string }>(c, 'POST', '/v1/notifications/webhooks', { url, event_types: events.map(name => ({ name })) }, { fetchImpl })

export const listPaypalWebhooks = (c: PaypalCreds, fetchImpl?: Fetch) =>
  paypalRequest<{ webhooks?: { id: string; url: string }[] }>(c, 'GET', '/v1/notifications/webhooks', undefined, { fetchImpl }).then(r => r?.webhooks ?? [])

export const deletePaypalWebhook = (c: PaypalCreds, id: string, fetchImpl?: Fetch) =>
  paypalRequest<void>(c, 'DELETE', `/v1/notifications/webhooks/${encodeURIComponent(id)}`, undefined, { fetchImpl })

export interface PaypalSignature {
  authAlgo: string
  certUrl: string
  transmissionId: string
  transmissionSig: string
  transmissionTime: string
}

/** The five headers PayPal signs a delivery with; null when one is missing. */
export function signatureHeaders(h: { get(name: string): string | null }): PaypalSignature | null {
  const s = {
    authAlgo: h.get('paypal-auth-algo') ?? '',
    certUrl: h.get('paypal-cert-url') ?? '',
    transmissionId: h.get('paypal-transmission-id') ?? '',
    transmissionSig: h.get('paypal-transmission-sig') ?? '',
    transmissionTime: h.get('paypal-transmission-time') ?? '',
  }
  return Object.values(s).every(Boolean) ? s : null
}

/** The verify-webhook-signature body: the event goes in exactly as it arrived, never parsed and written again. */
export function verifyBody(rawBody: string, sig: PaypalSignature, webhookId: string): string {
  const head = JSON.stringify({
    auth_algo: sig.authAlgo,
    cert_url: sig.certUrl,
    transmission_id: sig.transmissionId,
    transmission_sig: sig.transmissionSig,
    transmission_time: sig.transmissionTime,
    webhook_id: webhookId,
  })
  return `${head.slice(0, -1)},"webhook_event":${rawBody}}`
}

/** PayPal's own answer on whether this delivery is genuine for this store's webhook. */
export async function verifyPaypalWebhook(c: PaypalCreds, rawBody: string, sig: PaypalSignature, webhookId: string, fetchImpl?: Fetch): Promise<boolean> {
  const r = await paypalRequest<{ verification_status?: string }>(c, 'POST', '/v1/notifications/verify-webhook-signature', undefined, { rawBody: verifyBody(rawBody, sig, webhookId), fetchImpl })
  return r?.verification_status === 'SUCCESS'
}
