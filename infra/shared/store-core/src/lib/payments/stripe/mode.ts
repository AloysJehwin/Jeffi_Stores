// The platform switch for card payments through a store's own Stripe account, and which keys it lets in. Read on the
// server only. Off by default: no card in the admin, no option at checkout, and the Stripe routes answer 404.

export type StripeMode = 'off' | 'test' | 'live'

/** STRIPE_PAYMENTS=off|test|live; anything else is off. */
export function stripeMode(env: Record<string, string | undefined> = process.env): StripeMode {
  const v = (env.STRIPE_PAYMENTS ?? '').trim().toLowerCase()
  return v === 'test' || v === 'live' ? v : 'off'
}

export type KeyProblem = 'off' | 'secret_key' | 'not_restricted' | 'wrong_mode'

/**
 * Whether a pasted key may be saved under this switch: a restricted key only, `rk_test_` in test and `rk_live_` in live.
 * A full secret key is refused in every state, and a test key never passes in live: it would mark orders paid with no money.
 */
export function keyProblem(key: string, mode: StripeMode = stripeMode()): KeyProblem | null {
  const k = key.trim()
  if (mode === 'off') return 'off'
  if (/^sk_/.test(k)) return 'secret_key'
  if (!/^rk_(test|live)_[A-Za-z0-9]{10,}$/.test(k)) return 'not_restricted'
  return k.startsWith(`rk_${mode}_`) ? null : 'wrong_mode'
}

/** A saved key still works under the switch as it is now (a test key stops when the platform goes live). */
export const keyUsable = (key: string | null | undefined, mode: StripeMode = stripeMode()): boolean => !!key && keyProblem(key, mode) === null

export const webhookSecretValid = (s: string): boolean => /^whsec_[A-Za-z0-9+/=_-]{10,}$/.test(s.trim())

/** Only stores outside India ever see Stripe. */
export const stripeAllowedFor = (region: { isIndia: boolean } | null | undefined, mode: StripeMode = stripeMode()): boolean =>
  mode !== 'off' && region?.isIndia === false

/** What the restricted key must be allowed to do, as Stripe's dashboard names it. */
export const STRIPE_KEY_PERMISSIONS = [
  { resource: 'Checkout Sessions', access: 'Write' },
  { resource: 'Refunds', access: 'Write' },
  { resource: 'PaymentIntents', access: 'Read' },
] as const

/** The events the store's webhook endpoint sends us. */
export const STRIPE_WEBHOOK_EVENTS = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'checkout.session.expired',
  'refund.created',
  'refund.updated',
  'refund.failed',
] as const

/** The store's webhook address, as the merchant pastes it into Stripe. */
export const stripeWebhookUrl = (storeBase: string, slug: string): string =>
  `${storeBase.replace(/\/$/, '')}/api/webhooks/stripe/${encodeURIComponent(slug)}`
