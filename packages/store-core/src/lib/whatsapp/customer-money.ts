import 'server-only'
import { queryMany, withTransaction } from '@/lib/shared/db'
import { storeBaseUrlAsync } from '@/lib/catalog/brand'
import { isWithinWindow, rewardsGameConfig, rewardsGamePlayable, type HomepageSection } from '@/lib/catalog/homepage-sections'
import { phone10 } from '@/lib/orders/by-phone'
import { getCustomerCreditStatus } from '@/lib/payments/financial'
import { createOrderPaymentLink, PaymentLinkError } from '@/lib/payments/payment-link'
import { getLoyaltyAccount } from '@/lib/loyalty/queries'
import { getLoyaltySettings } from '@/lib/loyalty/settings'
import { insertUserCoupon } from '@/lib/loyalty/coupons'
import { tierName } from '@/lib/loyalty/tiers'
import { getOrCreateReferralCode } from '@/lib/referrals/codes'
import { isReferralLive } from '@/lib/referrals/settings'
import { postMessage } from '@/lib/support/messages'
import type { SessionRow } from '@/lib/support/sessions'
import type { AgentRef } from '@/lib/support/admin'
import { chatPhone, inr, isWhatsAppChat, windowOf } from '@/lib/support/inbox/common'
import { findUserByPhone, inboxCapabilities } from '@/lib/support/inbox/context'
import { InboxError, windowClosed } from '@/lib/support/inbox/errors'
import { takeChat } from '@/lib/whatsapp/products'
import type { SupportMessage } from '@/lib/support/types'

// The customer's money in a WhatsApp chat: unpaid orders and credit (the Receivables rules, for one customer), a statement
// with each payment link in ONE message, a personal single-use coupon, and the loyalty / referral / game facts. Every send is staff's click.

const IST = `'Asia/Kolkata'`
const INV = `COALESCE(o.invoice_date, o.created_at)`
// Same as lib/finance/receivables.ts: a live order that is unpaid or partial; age in IST days from the invoice (else order) date.
const OPEN = `o.payment_status IN ('unpaid','partial') AND o.status NOT IN ('draft','cancelled','cancel_rejected','returned')`
const DAYS = `((NOW() AT TIME ZONE ${IST})::date - (${INV} AT TIME ZONE ${IST})::date)`
const OVERDUE_DAYS = 60
const MAX_STATEMENT_ORDERS = 10

export type DueBucket = 'd0_30' | 'd31_60' | 'd60_plus'

export interface DueOrder {
  id: string
  number: string
  date: string
  total: number
  due: number
  ageDays: number
  bucket: DueBucket
  overdue: boolean
}

export interface ChatDues {
  customerId: string | null
  orders: DueOrder[]
  totalDue: number
  credit: { limit: number; used: number; available: number; overLimit: boolean } | null
  paymentLinks: boolean
}

const round2 = (n: number) => Math.round(n * 100) / 100
const bucketOf = (days: number): DueBucket => (days <= 30 ? 'd0_30' : days <= 60 ? 'd31_60' : 'd60_plus')
const dateOf = (iso: string | Date) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })

/** The chat's customer: the signed-in account, else the account on the chat's WhatsApp number. */
export async function chatCustomerId(s: SessionRow): Promise<string | null> {
  if (s.user_id) return s.user_id
  return findUserByPhone(phone10(await chatPhone(s)))
}

export async function getChatDues(s: SessionRow): Promise<ChatDues> {
  const customerId = await chatCustomerId(s)
  const paymentLinks = (await inboxCapabilities(null)).paymentLink
  if (!customerId) return { customerId: null, orders: [], totalDue: 0, credit: null, paymentLinks }
  const rows = await queryMany<{ id: string; order_number: string; at: string; total: number; paid: number; days: number }>(
    `SELECT o.id::text, o.order_number, ${INV} AS at, o.total_amount::float AS total, ${DAYS}::int AS days,
            COALESCE((SELECT sum(p.amount) FROM payments p WHERE p.order_id = o.id AND p.status = 'completed'), 0)::float AS paid
       FROM orders o WHERE o.user_id = $1 AND o.draft_of_id IS NULL AND ${OPEN}
      ORDER BY ${INV} ASC LIMIT 50`,
    [customerId]
  )
  const orders: DueOrder[] = rows
    .map(r => ({ id: r.id, number: r.order_number, date: new Date(r.at).toISOString(), total: r.total, due: round2(Math.max(0, r.total - r.paid)), ageDays: Math.max(0, r.days), bucket: bucketOf(r.days), overdue: r.days > OVERDUE_DAYS }))
    .filter(o => o.due > 0)
  const c = await getCustomerCreditStatus(customerId).catch(() => null)
  const credit = c && c.credit_limit > 0 ? { limit: c.credit_limit, used: c.outstanding, available: c.available, overLimit: c.is_over_limit } : null
  return { customerId, orders, totalDue: round2(orders.reduce((n, o) => n + o.due, 0)), credit, paymentLinks }
}

function mustHaveOpenWindow(s: SessionRow) {
  if (isWhatsAppChat(s) && !windowOf(s).open) throw windowClosed()
}

/** The statement text: each unpaid order with its due, total and (when the store takes online payments) its link. */
export function statementText(orders: DueOrder[], links: Map<string, string>, totalDue: number): string {
  const lines = orders.map(o => {
    const url = links.get(o.id)
    return `#${o.number} · ${dateOf(o.date)} · due ${inr(o.due)} of ${inr(o.total)}${url ? `\nPay: ${url}` : ''}`
  })
  return [`Statement of your pending orders (${inr(totalDue)} due):`, ...lines].join('\n\n')
}

/** One message: the statement and a payment link per unpaid order. Window open only (409 window_closed). */
export async function sendStatement(s: SessionRow, agent: AgentRef): Promise<{ message: SupportMessage; orders: number; totalDue: number }> {
  mustHaveOpenWindow(s)
  const dues = await getChatDues(s)
  if (!dues.customerId) throw new InboxError('Save this contact as a customer first', 409)
  const orders = dues.orders.slice(0, MAX_STATEMENT_ORDERS)
  if (!orders.length) throw new InboxError('This customer has nothing due', 409)
  const links = new Map<string, string>()
  if (dues.paymentLinks) {
    for (const o of orders) {
      try {
        links.set(o.id, (await createOrderPaymentLink(o.id, 48, false)).paymentLinkUrl)
      } catch (e) {
        if (!(e instanceof PaymentLinkError)) throw new InboxError('A payment link could not be made right now', 502)
      }
    }
  }
  const chat = await takeChat(s, agent)
  const message = await postMessage({ session: chat, sender: 'admin', adminId: agent.adminId, text: statementText(orders, links, dues.totalDue) })
  return { message, orders: orders.length, totalDue: dues.totalDue }
}

export interface CouponInput {
  discountType: 'percentage' | 'fixed'
  value: number
  minOrder: number
  validDays: number
}

/** Same limits as the admin agent's personalized coupon (percent 1..100, fixed up to ₹10,00,000, 1..365 days). */
export function validateCoupon(i: CouponInput): CouponInput {
  if (!Number.isFinite(i.value) || i.value <= 0) throw new InboxError('Enter a discount above zero', 400)
  if (i.discountType === 'percentage' && i.value > 100) throw new InboxError('A percentage cannot exceed 100', 400)
  if (i.discountType === 'fixed' && i.value > 1_000_000) throw new InboxError('That amount is too large', 400)
  if (!Number.isFinite(i.minOrder) || i.minOrder < 0) throw new InboxError('The minimum order cannot be negative', 400)
  return { ...i, validDays: Math.min(365, Math.max(1, Math.floor(i.validDays || 30))) }
}

export function couponText(code: string, i: CouponInput, validUntil: Date): string {
  const off = i.discountType === 'percentage' ? `${i.value}% off` : `${inr(i.value)} off`
  const min = i.minOrder > 0 ? ` on orders above ${inr(i.minOrder)}` : ''
  return `Here's a code for you: ${code} — ${off}${min}, valid till ${dateOf(validUntil)}. It works once, only for you.`
}

/** Create a single-use coupon for the chat's customer (the table and flags the admin agent's coupon writes) and post the code. */
export async function createAndSendCoupon(s: SessionRow, input: CouponInput, agent: AgentRef): Promise<{ message: SupportMessage; code: string; validUntil: string }> {
  mustHaveOpenWindow(s)
  const customerId = await chatCustomerId(s)
  if (!customerId) throw new InboxError('Save this contact as a customer first', 409)
  const i = validateCoupon(input)
  const validUntil = new Date(Date.now() + i.validDays * 86400000)
  const example = i.discountType === 'percentage' ? `${i.value}% off` : `₹${i.value} off`
  const made = await withTransaction(client =>
    insertUserCoupon(client, {
      prefix: 'OFFER',
      description: `Personal offer: ${example}`,
      discountType: i.discountType === 'percentage' ? 'percentage' : 'fixed',
      value: i.value,
      minPurchase: i.minOrder,
      maxDiscount: null,
      validUntil,
      campaign: 'manual_offer',
      userId: customerId,
    })
  )
  const chat = await takeChat(s, agent)
  const message = await postMessage({ session: chat, sender: 'admin', adminId: agent.adminId, text: couponText(made.code, i, validUntil) })
  return { message, code: made.code, validUntil: validUntil.toISOString() }
}

export interface ChatRewards {
  loyalty: { points: number; tier: string; pointValue: number; minRedeemPoints: number } | null
  referralUrl: string | null
  gameUrl: string | null
}

/** Loyalty balance, referral link and rewards-game link; each null when that feature is off for the store (or no customer). */
export async function getChatRewards(s: SessionRow): Promise<ChatRewards> {
  const customerId = await chatCustomerId(s)
  if (!customerId) return { loyalty: null, referralUrl: null, gameUrl: null }
  const [settings, referralLive, games] = await Promise.all([
    getLoyaltySettings(),
    isReferralLive(),
    queryMany<Pick<HomepageSection, 'config' | 'starts_at' | 'ends_at'>>(`SELECT config, starts_at, ends_at FROM homepage_sections WHERE type = 'rewards_game' AND is_active = true`),
  ])
  const base = await storeBaseUrlAsync()
  const account = settings.enabled ? await getLoyaltyAccount(customerId) : null
  const code = referralLive ? await getOrCreateReferralCode(customerId).catch(() => null) : null
  const gameLive = games.some(g => isWithinWindow(g) && rewardsGamePlayable(rewardsGameConfig(g)))
  return {
    loyalty: account ? { points: account.points, tier: tierName(account.tier), pointValue: settings.pointValue, minRedeemPoints: settings.minRedeemPoints } : null,
    referralUrl: code ? `${base}/r/${encodeURIComponent(code)}` : null,
    gameUrl: gameLive ? base : null,
  }
}
