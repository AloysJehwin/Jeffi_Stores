import 'server-only'
import crypto from 'crypto'
import { getCentralRazorpay } from '@/lib/payments/razorpay'
import { centralRazorpay } from '@/lib/integrations/central'
import { PLATFORM_ORDER_CURRENCY, createPlatformOrder } from '@controller/lib/payments/platform-order'
import { issuePlatformInvoiceLater } from '@/lib/billing/platform-invoice'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { intlBillingEnabled, platformPay } from '@controller/lib/region/intl-billing'
import { ownerDraftRegion } from '@controller/lib/region/draft-region'
import { benefitFor, markBenefitsUsed, releaseBenefits, type FittingBenefit } from '@controller/lib/platform-coupons/claims'
import { designOffInr } from '@controller/lib/platform-coupons/terms'
import { DESIGN_PRICES, allowanceOf, designPaid, type DesignKind } from './allowance'
import { OPEN_MS, couponPayment, holdForOrder, markCouponUsed, openOrder, payByCoupon, restingHolds } from './design-coupon'
import { chosenDesign, restoresSite } from './draft-site'
import {
  addDesignOrder,
  getStudioSession,
  getStudioSessionByDesignOrder,
  getStudioSessionById,
  markDesignPaid,
  promiseFreeDesign,
  setDesignOrderTheme,
  storeOfStudio,
  studiosWithOpenPayments,
  type DesignPayment,
  type StudioSession,
} from './sessions'
import { startSavedDesign } from './setup'

// A store's site design is paid for in the wizard's Your site step (2026-12-25): the AI's design or a ready-made theme,
// at half its regular price (DESIGN_PRICES) for new stores, GST included as in the plan's price. The browser's callback
// confirms the payment; the platform webhook, a look back on the studio's next load and the daily billing_sweep are the
// fallbacks. Each gives the owner what they paid for at once: the AI's build started, or the theme applied. The tax
// invoice waits for the store (the wizard has no tenant yet): submission issues it, one per payment (platform_invoices
// kind site_design), and the sweep any that did not go out.

/** India pays in rupees with GST, abroad by card; 'ask' while international billing is off (built after approval). */
export type DesignPay = 'india' | 'card' | 'ask'

export interface DesignQuoteLine {
  listInr: number
  priceInr: number
  /** A theme paid for first counts toward the AI's design. */
  creditInr: number
  /** What the owner's coupon takes off what is left, and its code; null without one. */
  couponInr: number | null
  couponCode: string | null
  /** What is charged, and the GST inside it (India; an export carries none). */
  gstInr: number
  totalInr: number
}
export interface DesignQuote {
  pay: DesignPay
  ai: DesignQuoteLine
  theme: DesignQuoteLine
}

type Fail = { ok: false; error: string; code?: string; status: number }
const no = (error: string, status: number, code?: string): Fail => ({ ok: false, error, status, ...(code ? { code } : {}) })

/** `abroad`: as the application itself says; without it, the country on the draft. */
export async function designPay(ownerId: string, abroad?: boolean): Promise<DesignPay> {
  if (abroad === undefined ? (await ownerDraftRegion(ownerId)).isIndia : !abroad) return 'india'
  return (await intlBillingEnabled()) ? 'card' : 'ask'
}

const paidFor = (s: StudioSession | null, kind: DesignKind) =>
  (s?.design_payments ?? []).filter(p => p.paidAt && p.kind === kind).reduce((n, p) => n + Number(p.inr || 0), 0)

const r2 = (n: number) => Math.round(n * 100) / 100

/** The orders of this studio nobody paid yet: a benefit one of them holds is this purchase's own. */
const unpaidOrders = (s: StudioSession | null) => (s?.design_payments ?? []).filter(p => !p.payment).map(p => p.order)

/** What a design costs now, and the benefit of the owner's coupon in it. A coupon waits where nothing is paid here. */
async function priced(ownerId: string, kind: DesignKind, pay: DesignPay, s: StudioSession | null): Promise<{ line: DesignQuoteLine; fit: FittingBenefit | null }> {
  const { listInr, priceInr } = DESIGN_PRICES[kind]
  const creditInr = kind === 'ai' ? Math.min(priceInr, paidFor(s, 'theme')) : 0
  const dueInr = priceInr - creditInr
  const paid = designPaid(s)
  const nothingDue = pay === 'ask' || paid === 'ai' || paid === kind || !!s?.free_promised_at || !!s?.free_used_at
  const fit = nothingDue ? null : await benefitFor(ownerId, b => designOffInr(b, kind, { priceInr, dueInr }), unpaidOrders(s))
  const totalInr = r2(dueInr - (fit?.offInr ?? 0))
  // 18% GST inside what is left, as in the plan's invoice.
  const gstInr = pay === 'india' ? r2((totalInr * 18) / 118) : 0
  return { line: { listInr, priceInr, creditInr, couponInr: fit?.offInr ?? null, couponCode: fit?.code ?? null, gstInr, totalInr }, fit }
}

export async function designQuote(ownerId: string, s: StudioSession | null): Promise<DesignQuote> {
  const pay = await designPay(ownerId)
  const [ai, theme] = await Promise.all([priced(ownerId, 'ai', pay, s), priced(ownerId, 'theme', pay, s)])
  return { pay, ai: ai.line, theme: theme.line }
}

const draftOf = async (ownerId: string) => (await import('@/lib/tenant-registry')).getDraft(ownerId)

/**
 * A theme or the AI's design chosen in Your site (./draft-site.ts) that is neither paid for, promised free, begun before
 * payment moved here, made already, nor payable online: the application waits for the payment or the standard design
 * (the wizard's rule: onboard/_studio/site-step.ts). Not when the earlier store's site comes back.
 */
export async function designUnpaid(ownerId: string, abroad?: boolean): Promise<boolean> {
  const data = (await draftOf(ownerId))?.data
  const mode = restoresSite(data) ? null : chosenDesign(data, null)
  if (!mode) return false
  const s = await getStudioSession(ownerId)
  if (covers(designPaid(s), mode) || s?.free_promised_at || s?.free_used_at) return false
  if (s && (s.status === 'building' || Object.keys(s.pages ?? {}).length > 0)) return false
  return (await designPay(ownerId, abroad)) !== 'ask'
}

/**
 * A design is paid for and the application doesn't use it: our standard one is chosen (from another tab or device,
 * say), or the earlier store's site comes back. The owner is asked before it is sent, as it can't be changed after.
 */
export async function designUnused(ownerId: string): Promise<boolean> {
  const s = await getStudioSession(ownerId)
  if (!s || !designPaid(s) || s.installed_at) return false
  const data = (await draftOf(ownerId))?.data
  return restoresSite(data) || !chosenDesign(data, s)
}

/** Whether a ready-made theme may be applied: paid for (an AI design covers it), promised free, the free generation
 *  used before payment moved here, or not payable online. */
export async function themeAllowed(ownerId: string, s: StudioSession): Promise<boolean> {
  if (s.product !== 'store' || designPaid(s) || s.free_promised_at || s.free_used_at) return true
  return (await designPay(ownerId)) === 'ask'
}

/** What was taken beyond the design's price (less the coupon it was paid with): a theme and the AI's design both paid in
 *  full, from two tabs, or the same design twice. */
function overpaidInr(s: StudioSession): number {
  const paid = (s.design_payments ?? []).filter(p => p.payment)
  const kind = paid.some(p => p.kind === 'ai') ? 'ai' : 'theme'
  const coupon = Math.max(0, ...paid.filter(p => p.kind === kind).map(p => p.coupon?.inr ?? 0))
  return r2(paid.reduce((n, p) => n + Number(p.inr || 0), 0) - (DESIGN_PRICES[kind].priceInr - coupon))
}

const PAID = no('Already paid for.', 409, 'paid')
const PRICE_CHANGED = no('The price has changed. Check it and pay again.', 409, 'price_changed')

const covers = (paid: DesignKind | undefined, kind: DesignKind) => paid === 'ai' || paid === kind
/** Another tab was faster: the design is paid for by now, or the coupon went elsewhere. */
const beaten = async (id: string, kind: DesignKind) => (covers(designPaid(await getStudioSessionById(id)), kind) ? PAID : PRICE_CHANGED)

type DesignOrder = { ok: true; orderId: string; amount: number; currency: string; keyId: string | undefined }

/**
 * A Razorpay order for the design, recorded on the session before checkout opens. It holds the owner's coupon, which the
 * order before it gives up. Free with the coupon, the design needs no order: it is paid for now, and answered as after a
 * payment. `shownInr`: the total the owner agreed to; another one now answers price_changed.
 */
export async function createDesignOrder(
  ownerId: string,
  s: StudioSession,
  kind: DesignKind,
  theme?: string,
  shownInr?: number
): Promise<DesignOrder | { ok: true; session: StudioSession } | Fail> {
  if (s.product !== 'store') return no('Only a store’s design is paid for here.', 400)
  if (covers(designPaid(s), kind)) return PAID
  // Nothing would be made of it: the application left in another tab, or its site comes back with the store's data.
  const draft = await draftOf(ownerId)
  if (draft?.status === 'submitted') return no('Your application is already in, so its design can’t be paid for any more.', 409, 'submitted')
  if (restoresSite(draft?.data)) return no('Your earlier site comes back with your store’s data, so there is no design to pay for.', 409, 'restored')
  if (s.free_promised_at) return no('This design is built free once the plan is paid.', 409, 'promised')
  if (kind === 'ai' && (s.free_used_at || !s.direction)) return no('Pick a look first.', 409, 'not_ready')
  const pay = await designPay(ownerId)
  if (pay === 'ask') return no('Online payment from your country is not open yet.', 409, 'pay_offline')
  const { line: q, fit } = await priced(ownerId, kind, pay, s)
  const free = !!fit && !q.totalInr
  // A page from before coupons names no total: its price stands on the checkout, which a free design has not.
  if (shownInr == null ? free : shownInr !== q.totalInr) return PRICE_CHANGED
  const coupon: DesignPayment['coupon'] = fit ? { claimId: fit.claimId, index: fit.index, code: fit.code, inr: fit.offInr } : undefined
  const bought = { kind, ...(theme ? { theme } : {}), inr: q.totalInr, gst: q.gstInr, at: new Date().toISOString(), ...(coupon ? { coupon } : {}) }
  if (fit && free) {
    const order = couponPayment(fit)
    const marked = await payByCoupon(s.id, { order, ...bought }, fit)
    return marked ? { ok: true, session: (await handOver(marked, order, order)) ?? marked } : beaten(s.id, kind)
  }
  const amount = Math.round(q.totalInr * 100)
  const keyId = async () => (await centralRazorpay())?.key_id
  // A second click or tab pays the order already open: Razorpay takes one payment an order.
  const open = openOrder(s.design_payments, { kind, inr: q.totalInr, coupon })
  if (open) {
    if (await settleIfPaid(s.id, open.order)) return PAID
    if (fit && !(await holdForOrder(s.id, open, fit))) return beaten(s.id, kind)
    if (theme && theme !== open.theme) await setDesignOrderTheme(s.id, open.order, theme)
    return { ok: true, orderId: open.order, amount, currency: PLATFORM_ORDER_CURRENCY, keyId: await keyId() }
  }
  const notes: Record<string, string> = { purpose: 'site_design', owner_id: ownerId, session_id: s.id, kind, price_inr: String(q.totalInr), gst_inr: String(q.gstInr) }
  if (theme) notes.theme = theme
  if (coupon) Object.assign(notes, { coupon: coupon.code, coupon_inr: String(coupon.inr) })
  const order = await createPlatformOrder({
    amount,
    receipt: `sdes-${s.id.slice(0, 8)}-${Date.now().toString(36)}`.slice(0, 40),
    notes,
  })
  const entry: DesignPayment = { order: order.id, ...bought }
  // An order the coupon couldn't be held for is never handed out.
  const orderId = fit ? await holdForOrder(s.id, entry, fit) : (await addDesignOrder(s.id, entry), order.id)
  if (!orderId) return beaten(s.id, kind)
  if (theme && orderId !== order.id) await setDesignOrderTheme(s.id, orderId, theme)
  return { ok: true, orderId, amount: Number(order.amount), currency: String(order.currency), keyId: await keyId() }
}

/** Settles an order Razorpay already holds a captured payment for. */
async function settleIfPaid(sessionId: string, orderId: string): Promise<StudioSession | null> {
  const rzp = await getCentralRazorpay()
  const order = await rzp.orders.fetch(orderId).catch(() => null)
  if (order?.status !== 'paid') return null
  const payment = (await rzp.orders.fetchPayments(orderId).catch(() => null))?.items?.find(p => p.status === 'captured')
  return payment?.id ? settleDesignPayment(sessionId, orderId, payment.id) : null
}

/**
 * The studio loaded again after a payment the browser never confirmed (the tab closed): an open order Razorpay holds a
 * payment for is settled now, so the owner has what they paid for without waiting for the webhook. The last day's two
 * newest orders.
 */
export async function reconcileDesignOrders(s: StudioSession): Promise<StudioSession | null> {
  if (s.product !== 'store' || designPaid(s) === 'ai') return null
  const open = (s.design_payments ?? []).filter(p => !p.payment && Date.now() - Date.parse(p.at) < OPEN_MS).slice(-2)
  let settled: StudioSession | null = null
  for (const o of open) settled = (await settleIfPaid(s.id, o.order)) ?? settled
  return settled
}

const sameHex = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** Checkout's callback: the signature, then the order's own notes, then the payment is settled once. */
export async function confirmDesignPayment(
  ownerId: string,
  s: StudioSession,
  p: { orderId: string; paymentId: string; signature: string }
): Promise<{ ok: true; session: StudioSession } | Fail> {
  const secret = (await centralRazorpay())?.key_secret
  if (!secret) return no('Payments are not configured.', 400)
  const expected = crypto.createHmac('sha256', secret).update(`${p.orderId}|${p.paymentId}`).digest('hex')
  if (!sameHex(expected, p.signature)) return no('The payment could not be verified.', 400, 'bad_signature')
  const order = await (await getCentralRazorpay()).orders.fetch(p.orderId)
  if (order?.notes?.purpose !== 'site_design' || order.notes.owner_id !== ownerId || order.notes.session_id !== s.id)
    return no('This payment is not for your site.', 400, 'not_yours')
  const session = await settleDesignPayment(s.id, p.orderId, p.paymentId)
  return session ? { ok: true, session } : no('Start the studio first.', 404)
}

/**
 * The platform webhook's fallback for a payment the browser never confirmed. True when it was a design payment: its order
 * is in a studio's own record. The payment's notes (the browser can set them) decide nothing.
 */
export async function onDesignPaymentCaptured(payment: { id?: string; order_id?: string } | null | undefined): Promise<boolean> {
  const orderId = payment?.order_id ? String(payment.order_id) : ''
  if (!orderId || !payment?.id) return false
  const s = await getStudioSessionByDesignOrder(orderId)
  if (!s) return false
  await settleDesignPayment(s.id, orderId, String(payment.id))
  return true
}

/** Marks the order paid (once, whoever comes first), uses its coupon and hands over what it bought. */
async function settleDesignPayment(sessionId: string, orderId: string, paymentId: string): Promise<StudioSession | null> {
  const marked = await markDesignPaid(sessionId, orderId, paymentId)
  const session = marked ?? (await getStudioSessionById(sessionId))
  // Also when it was marked before: whoever did may have stopped in between.
  if (session) await markCouponUsed(session, orderId).catch(err => console.error('[studio] the coupon of a paid design was not marked used:', (err as Error).message))
  return marked ? handOver(marked, orderId, paymentId) : session
}

/**
 * What a payment bought, at once: the AI's build started, or the theme applied where no site stands yet. The invoice
 * goes out when the owner has applied for the store already, and staff hear of a payment beyond the price.
 */
async function handOver(marked: StudioSession, orderId: string, paymentId: string): Promise<StudioSession | null> {
  const store = await storeOfStudio(marked).catch(() => null)
  if (store) invoiceDesignPayments(marked, store)
  const over = overpaidInr(marked)
  if (over > 0) await reportOverpaid(marked, paymentId, over)
  const bought = marked.design_payments.find(x => x.order === orderId)
  if (bought?.kind === 'ai' && !marked.free_used_at) {
    const started = await startSavedDesign(marked).catch(err => (console.error('[studio] the paid design did not start:', (err as Error).message), false))
    if (started) return getStudioSessionById(marked.id)
  }
  if (bought?.kind === 'theme' && bought.theme && !Object.keys(marked.pages ?? {}).length) {
    const { applyTheme } = await import('./themes')
    const applied = await applyTheme(marked, bought.theme).catch(err => ({ ok: false as const, error: (err as Error).message }))
    if (applied.ok) return applied.session
    console.error('[studio] the paid theme was not applied:', applied.error)
  }
  return marked
}

function reportOverpaid(s: StudioSession, paymentId: string, inr: number) {
  const paid = s.design_payments.filter(p => p.payment)
  // Refunded on a payment that was as much: this one, or the one before it (a full price beside a coupon's).
  const refund = [...paid.filter(p => p.payment === paymentId), ...paid].find(p => p.inr >= inr)?.payment ?? paymentId
  const coupon = paid.find(p => p.coupon)?.coupon?.code
  return createAdminNotification({
    type: 'site_design_overpaid',
    category: 'finance',
    title: `Refund ${formatPlatformMoney(inr)}: a site design was paid for twice`,
    message: coupon
      ? `The owner paid more than the design’s price less the coupon ${coupon}. Refund the difference on this payment from the Razorpay dashboard.`
      : 'The owner paid for a ready-made theme and for the AI’s design in full. Refund the difference on this payment from the Razorpay dashboard.',
    link: `https://dashboard.razorpay.com/app/payments/${refund}`,
    entityType: 'razorpay_payment',
    entityId: refund,
    severity: 'warning',
    scope: 'financial:read',
  }).catch(() => {})
}

/** Jeffi's tax invoice for each design payment; idempotent per payment (platform_invoices kind, external_ref). */
export function invoiceDesignPayments(s: StudioSession, tenantId: string): void {
  for (const p of s.design_payments ?? []) {
    if (!p.payment || !(p.inr > 0)) continue
    issuePlatformInvoiceLater({
      tenantId,
      kind: 'site_design',
      externalRef: p.payment,
      description: `${p.kind === 'ai' ? 'AI site design' : 'Ready-made site theme'}${p.coupon ? ` (coupon ${p.coupon.code})` : ''}`,
      // As the plan's invoice: the same SAC, GST inside what was paid.
      sac: '998315',
      amountInr: p.inr,
      pricesIncludeGst: true,
    })
  }
}

/**
 * The application is in and its buyer's details are saved: the design paid for in Your site gets its tax invoice. For a
 * store abroad while online payment there is off, the design stays free even if that opens before its setup; before the
 * application it follows the country (designPay), which the owner may still change.
 */
export async function designSubmitted(ownerId: string, tenantId: string): Promise<void> {
  const s = await getStudioSession(ownerId)
  if (!s) return
  invoiceDesignPayments(s, tenantId)
  if (allowanceOf(s).payFirst && (await platformPay(tenantId)) === 'ask') await promiseFreeDesign(s.id)
}

/** The daily billing_sweep: open design orders Razorpay took money for, coupons held by orders nobody paid, and tax
 *  invoices that never went out. Returns how many payments were settled. */
export async function sweepDesignPayments(): Promise<number> {
  let settled = 0
  for (const s of await studiosWithOpenPayments()) {
    const store = await storeOfStudio(s).catch(() => null)
    if (store) invoiceDesignPayments(s, store)
    for (const o of (s.design_payments ?? []).filter(p => !p.payment && Date.now() - Date.parse(p.at) < 7 * OPEN_MS))
      if (await settleIfPaid(s.id, o.order)) settled++
  }
  return settled + (await freeRestingCoupons())
}

/** A coupon held for a week by an order nobody paid is the owner's again; one of a paid order is used. */
async function freeRestingCoupons(): Promise<number> {
  let settled = 0
  for (const h of await restingHolds()) {
    try {
      if (h.paid) {
        await markBenefitsUsed(h.order)
        continue
      }
      // Asked once more. While Razorpay doesn't answer the coupon stays held; an order it doesn't know was never paid.
      const status = h.sessionId ? await orderStatus(h.order) : 'gone'
      if (status === 'paid') settled += (await settleIfPaid(h.sessionId!, h.order)) ? 1 : 0
      else if (status) await releaseBenefits(h.order)
    } catch (err) {
      console.error('[studio] a held coupon was not settled:', (err as Error).message)
    }
  }
  return settled
}

const orderStatus = async (orderId: string): Promise<string | null> =>
  (await getCentralRazorpay()).orders.fetch(orderId).then(
    o => String(o?.status ?? '') || null,
    (e: { statusCode?: number }) => (e?.statusCode === 400 || e?.statusCode === 404 ? 'gone' : null)
  )
