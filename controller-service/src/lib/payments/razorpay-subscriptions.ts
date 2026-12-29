import { getCentralRazorpay } from '@/lib/payments/razorpay'
import { centralRazorpay } from '@/lib/integrations/central'
import { controlPlanePool } from '@/lib/tenant-registry'
import { minorDigits } from '@jeffi/pricing'

// Razorpay calls for workspace billing (lib/billing). One combined plan per distinct cycle amount, so a workspace's
// whole total (plan + add-ons + sites) is one subscription and one mandate. Everything works on rzp_test_ keys.
// Amounts are in the smallest unit of the subscription's currency (rupees unless a store abroad pays its own).

export type BillingInterval = 'monthly' | 'yearly'
export type RazorpayMode = 'test' | 'live'

/** Paise for a monthly price: monthly = priceInrMonth, yearly = 10× monthly (2 free months baked in). */
export function subscriptionPaise(priceInrMonth: number, interval: BillingInterval): number {
  const paise = Math.round(priceInrMonth * 100)
  return interval === 'yearly' ? paise * 10 : paise
}

/** test for rzp_test_ keys, so a test plan id is never used with live keys (and the reverse). */
export function razorpayMode(keyId: string | null | undefined): RazorpayMode {
  return (keyId ?? '').startsWith('rzp_test_') ? 'test' : 'live'
}

/** The central account's mode, from its key prefix. */
export async function centralRazorpayMode(): Promise<RazorpayMode> {
  return razorpayMode((await centralRazorpay())?.key_id)
}

// BILLING_TEST_PERIOD=weekly makes staging plans weekly (Razorpay's shortest daily plan is 7 days); test mode only.
function planPeriod(interval: BillingInterval, mode: RazorpayMode): { period: string; label: string } {
  if (mode === 'test' && process.env.BILLING_TEST_PERIOD === 'weekly') return { period: 'weekly', label: 'Weekly (test)' }
  return interval === 'yearly' ? { period: 'yearly', label: 'Yearly' } : { period: 'monthly', label: 'Monthly' }
}

const planIdCache = new Map<string, string>()
const STORED = 'razorpay_plans'

async function storedPlanId(key: string): Promise<string | undefined> {
  const r = await controlPlanePool().query<{ value: string }>(`SELECT value FROM platform_infra WHERE key = $1`, [STORED])
  try {
    return JSON.parse(r.rows[0]?.value ?? '{}')[key] || undefined
  } catch {
    return undefined
  }
}

async function storePlanId(key: string, id: string): Promise<void> {
  await controlPlanePool().query(
    `INSERT INTO platform_infra (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = (COALESCE(platform_infra.value, '{}')::jsonb || $2::jsonb)::text, updated_at = now()`,
    [STORED, JSON.stringify({ [key]: id })]
  )
}

/** period is the plan's Razorpay period: the interval, or weekly under BILLING_TEST_PERIOD. Rupee keys keep their old form. */
export const combinedPlanKey = (mode: RazorpayMode, period: string, paise: number, currency = 'INR') =>
  currency === 'INR' ? `combo:${mode}:${period}:${paise}` : `combo:${mode}:${period}:${currency}:${paise}`

/** A plan's price as its name shows it: ₹2,999 for rupees, USD 19.99 otherwise. */
const shownPrice = (minor: number, currency: string) =>
  currency === 'INR'
    ? `₹${(minor / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
    : `${currency} ${(minor / 10 ** minorDigits(currency)).toFixed(minorDigits(currency))}`

/** The Razorpay plan for one cycle amount in one currency, cached in process and in platform_infra 'razorpay_plans'. */
export async function ensureCombinedPlan(interval: BillingInterval, paise: number, currency = 'INR'): Promise<string> {
  if (!(paise > 0)) throw new Error(`Subscription amount must be positive (got ${paise})`)
  const mode = await centralRazorpayMode()
  const { period, label } = planPeriod(interval, mode)
  const key = combinedPlanKey(mode, period, paise, currency)
  const known = planIdCache.get(key) ?? (await storedPlanId(key))
  if (known) {
    planIdCache.set(key, known)
    return known
  }
  const plan = await ((await getCentralRazorpay()).plans as any).create({
    period,
    interval: 1,
    item: { name: `Jeffi Commerce, ${label} ${shownPrice(paise, currency)}`, amount: paise, unit_amount: paise, currency, description: `${label} Jeffi subscription` },
    notes: { billing: 'combined', billing_interval: interval, amount_paise: String(paise), ...(currency === 'INR' ? {} : { currency }) },
  })
  planIdCache.set(key, plan.id)
  await storePlanId(key, plan.id)
  return plan.id as string
}

export interface CreatedSubscription {
  subscriptionId: string
  shortUrl: string
  planId: string
}

/**
 * A combined subscription. startAt (unix seconds) keeps the billing date when it replaces one; upfrontPaise is the
 * proration for the rest of the current cycle, the only amount Razorpay collects at authorisation then.
 */
export async function createBillingSubscription(opts: {
  interval: BillingInterval
  amountPaise: number
  /** ISO 4217; rupees when not set. The plan and the upfront add-on are in it. */
  currency?: string
  startAt?: number | null
  upfrontPaise?: number
  upfrontLabel?: string
  ownerEmail: string
  notes: Record<string, string>
}): Promise<CreatedSubscription> {
  const currency = opts.currency ?? 'INR'
  const planId = await ensureCombinedPlan(opts.interval, opts.amountPaise, currency)
  const upfront = Math.round(opts.upfrontPaise ?? 0)
  const sub = await ((await getCentralRazorpay()).subscriptions as any).create({
    plan_id: planId,
    total_count: opts.interval === 'yearly' ? 10 : 120, // Razorpay requires a count; ~10 years either way
    quantity: 1,
    customer_notify: 1, // Razorpay's 24-hour pre-debit notice
    ...(opts.startAt ? { start_at: Math.floor(opts.startAt) } : {}),
    ...(upfront > 0 ? { addons: [{ item: { name: opts.upfrontLabel ?? 'Rest of this billing cycle', amount: upfront, currency } }] } : {}),
    notes: opts.notes,
    notify_info: { notify_email: opts.ownerEmail },
  })
  return { subscriptionId: sub.id as string, shortUrl: (sub.short_url ?? '') as string, planId }
}

/** A one-time add-on charged with the subscription's next invoice (domain renewals), in its currency. Returns the add-on id. */
export async function addSubscriptionAddon(subscriptionId: string, item: { name: string; amountPaise: number; currency?: string; description?: string }): Promise<string> {
  const rz: any = await getCentralRazorpay()
  const addon = await rz.subscriptions.createAddon(subscriptionId, {
    item: { name: item.name, amount: Math.round(item.amountPaise), currency: item.currency ?? 'INR', description: item.description ?? item.name },
    quantity: 1,
  })
  return addon.id as string
}

/** An add-on; invoice_id is set once a charge has billed it. */
export async function fetchAddon(addonId: string): Promise<{ id: string; invoice_id: string | null } | null> {
  const a = await ((await getCentralRazorpay()) as any).addons.fetch(addonId).catch(() => null)
  return a ? { id: a.id, invoice_id: a.invoice_id ?? null } : null
}

export async function deleteAddon(addonId: string): Promise<void> {
  await ((await getCentralRazorpay()) as any).addons.delete(addonId)
}

/** Part of a charge back to the payer (lines removed but still on an unapproved, higher mandate). */
export async function refundPayment(paymentId: string, amountPaise: number, notes: Record<string, string>): Promise<string> {
  const r = await ((await getCentralRazorpay()).payments as any).refund(paymentId, { amount: Math.round(amountPaise), speed: 'normal', notes })
  return r.id as string
}

/** Refunds of a payment: a coupon's share is looked for here before it is given back again. */
export async function listPaymentRefunds(paymentId: string): Promise<{ id: string; amount: number; notes: Record<string, string> }[]> {
  const r = await ((await getCentralRazorpay()).payments as any).fetchMultipleRefund(paymentId, { count: 100 })
  return (r?.items ?? []).map((x: any) => ({ id: String(x.id), amount: Number(x.amount) || 0, notes: x.notes && !Array.isArray(x.notes) ? x.notes : {} }))
}

/** Paid invoices of a subscription (the sweep's catch-up for missed charge webhooks). */
export async function listSubscriptionInvoices(subscriptionId: string): Promise<{ id: string; payment_id: string | null; status: string; amount: number; paid_at: number | null }[]> {
  const r = await ((await getCentralRazorpay()).invoices as any).all({ subscription_id: subscriptionId, count: 10 })
  return (r?.items ?? []).map((i: any) => ({ id: i.id, payment_id: i.payment_id ?? null, status: i.status, amount: Number(i.amount_paid ?? i.amount ?? 0), paid_at: i.paid_at ?? null }))
}

// Razorpay's answer to a cycle-end cancel before any cycle has started (seen in test mode on a created subscription).
const NO_CYCLE = /no billing cycle is going on/i

/**
 * Cancel a Razorpay subscription. At cycle end by default, so the workspace keeps the period it paid for; the
 * resulting cancelled/completed webhook ends its lines. With no cycle started yet nothing has been paid for, so a
 * cycle-end cancel that Razorpay refuses is made at once.
 */
export async function cancelSubscription(
  subscriptionId: string,
  opts?: { cancelAtCycleEnd?: boolean }
): Promise<{ status: string; endsAt: number | null }> {
  const cancelAtCycleEnd = opts?.cancelAtCycleEnd !== false
  const subs = (await getCentralRazorpay()).subscriptions as any
  // The SDK takes a boolean (true sends cancel_at_cycle_end=1); an options object is truthy, so it always meant cycle end.
  let sub: any
  try {
    sub = await subs.cancel(subscriptionId, cancelAtCycleEnd)
  } catch (e: any) {
    if (!cancelAtCycleEnd || !NO_CYCLE.test(e?.error?.description ?? '')) throw e
    sub = await subs.cancel(subscriptionId, false)
  }
  return {
    status: (sub?.status ?? 'cancelled') as string,
    endsAt: (sub?.current_end ?? sub?.ended_at ?? null) as number | null,
  }
}

export async function getSubscription(subscriptionId: string): Promise<any> {
  return ((await getCentralRazorpay()).subscriptions as any).fetch(subscriptionId)
}

/** Verify a Razorpay webhook signature. Throws if it doesn't match. */
export async function verifyWebhookSignature(rawBody: string, signature: string): Promise<void> {
  const secret = (await centralRazorpay())?.webhook_secret
  if (!secret) throw new Error('The central Razorpay webhook secret is not set')
  const crypto = require('crypto') as typeof import('crypto')
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex')
  if (expected !== signature) throw new Error('Webhook signature mismatch')
}
