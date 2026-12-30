// Stripe's REST API with plain fetch: form-encoded bodies, a pinned API version and an idempotency key on every POST.
// Written against docs.stripe.com (Checkout Sessions in payment mode, Refunds, idempotent requests, versioning).
// The key is the store's own restricted key; nothing here falls back to a platform key.
import 'server-only'

export const STRIPE_API_VERSION = '2026-12-16.endive'
const API = 'https://api.stripe.com'

export class StripeError extends Error {
  constructor(message: string, public status: number, public type?: string, public code?: string) {
    super(message)
    this.name = 'StripeError'
  }
}

type Param = string | number | boolean | null | undefined | Param[] | { [k: string]: Param }

/** Stripe's form encoding: nested keys in brackets, arrays by index, empty values left out. */
export function formEncode(params: Record<string, Param>): string {
  const out: string[] = []
  const walk = (key: string, v: Param) => {
    if (v == null || v === '') return
    if (Array.isArray(v)) v.forEach((x, i) => walk(`${key}[${i}]`, x))
    else if (typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(`${key}[${k}]`, x)
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`)
  }
  for (const [k, v] of Object.entries(params)) walk(k, v)
  return out.join('&')
}

export async function stripeRequest<T = any>(
  key: string,
  method: 'GET' | 'POST',
  path: string,
  params: Record<string, Param> = {},
  opts: { idempotencyKey?: string; fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<T> {
  const body = formEncode(params)
  const url = method === 'GET' && body ? `${API}${path}?${body}` : `${API}${path}`
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, 'Stripe-Version': STRIPE_API_VERSION }
  if (method === 'POST') {
    headers['Content-Type'] = 'application/x-www-form-urlencoded'
    if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey.slice(0, 255)
  }
  const res = await (opts.fetchImpl ?? fetch)(url, {
    method,
    headers,
    body: method === 'POST' ? body : undefined,
    signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
  })
  const data: any = await res.json().catch(() => null)
  if (!res.ok) {
    const e = data?.error ?? {}
    throw new StripeError(e.message || `Stripe answered ${res.status}`, res.status, e.type, e.code)
  }
  return data as T
}

export interface CheckoutSession {
  id: string
  url: string | null
  status: 'open' | 'complete' | 'expired' | null
  payment_status: 'paid' | 'unpaid' | 'no_payment_required'
  amount_total: number | null
  currency: string | null
  client_reference_id: string | null
  payment_intent: string | null
  metadata: Record<string, string> | null
  livemode: boolean
  expires_at: number
}

export interface CheckoutInput {
  /** The whole order in the currency's smallest unit (cents; yen for JPY). */
  amountMinor: number
  currency: string
  /** One line for the whole order: its total already holds shipping, discounts and tax. */
  description: string
  successUrl: string
  cancelUrl: string
  clientReferenceId: string
  metadata: Record<string, string>
  customerEmail?: string | null
  /** Seconds since the epoch, 30 minutes to 24 hours ahead. */
  expiresAt?: number
  locale?: string | null
}

/** A Checkout Session in payment mode for cards: the shopper pays on Stripe's page. */
export function createCheckoutSession(key: string, input: CheckoutInput, idempotencyKey: string, fetchImpl?: typeof fetch) {
  if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) throw new StripeError('The amount must be a whole number of minor units', 400)
  return stripeRequest<CheckoutSession>(
    key,
    'POST',
    '/v1/checkout/sessions',
    {
      mode: 'payment',
      allowed_payment_method_types: ['card'],
      line_items: [
        { quantity: 1, price_data: { currency: input.currency.toLowerCase(), unit_amount: input.amountMinor, product_data: { name: input.description.slice(0, 250) } } },
      ],
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      client_reference_id: input.clientReferenceId.slice(0, 200),
      customer_email: input.customerEmail || undefined,
      expires_at: input.expiresAt,
      locale: input.locale || undefined,
      metadata: input.metadata,
      payment_intent_data: { metadata: input.metadata },
    },
    { idempotencyKey, fetchImpl }
  )
}

export const retrieveCheckoutSession = (key: string, id: string, fetchImpl?: typeof fetch) =>
  stripeRequest<CheckoutSession>(key, 'GET', `/v1/checkout/sessions/${encodeURIComponent(id)}`, {}, { fetchImpl })

export interface StripeRefund {
  id: string
  amount: number
  currency: string
  payment_intent: string | null
  status: 'pending' | 'requires_action' | 'succeeded' | 'failed' | 'canceled'
  metadata: Record<string, string> | null
  failure_reason?: string | null
}

export function createRefund(
  key: string,
  input: { paymentIntent: string; amountMinor: number; metadata: Record<string, string> },
  idempotencyKey: string,
  fetchImpl?: typeof fetch
) {
  return stripeRequest<StripeRefund>(
    key,
    'POST',
    '/v1/refunds',
    { payment_intent: input.paymentIntent, amount: input.amountMinor, reason: 'requested_by_customer', metadata: input.metadata },
    { idempotencyKey, fetchImpl }
  )
}

/** A read the restricted key must be allowed (Checkout Sessions): proves the key works without creating anything. */
export async function testStripeKey(key: string, fetchImpl?: typeof fetch): Promise<{ ok: true; livemode: boolean } | { ok: false; message: string; status: number }> {
  try {
    const r = await stripeRequest<{ data: Array<{ livemode?: boolean }> }>(key, 'GET', '/v1/checkout/sessions', { limit: 1 }, { fetchImpl })
    return { ok: true, livemode: r.data?.[0]?.livemode ?? key.startsWith('rk_live_') }
  } catch (e: any) {
    return { ok: false, message: e?.message || 'Stripe did not answer', status: e?.status ?? 502 }
  }
}
