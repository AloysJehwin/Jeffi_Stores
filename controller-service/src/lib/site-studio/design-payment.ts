import 'server-only'
import crypto from 'crypto'
import { getCentralRazorpay } from '@/lib/payments/razorpay'
import { centralRazorpay } from '@/lib/integrations/central'
import { PLATFORM_ORDER_CURRENCY, createPlatformOrder } from '@controller/lib/payments/platform-order'
import { issuePlatformInvoiceLater } from '@/lib/billing/platform-invoice'
import { intlBillingEnabled } from '@controller/lib/region/intl-billing'
import { ownerDraftRegion } from '@controller/lib/region/draft-region'
import { DESIGN_PRICES, designPaid, type DesignKind } from './allowance'
import { addDesignOrder, getStudioSession, getStudioSessionByDesignOrder, getStudioSessionById, markDesignPaid, type StudioSession } from './sessions'
import { startSavedDesign } from './setup'

// A store's site design is paid for in the wizard's Your site step (2026-12-25): the AI's design or a ready-made theme,
// at half its regular price (DESIGN_PRICES) for new stores, GST included as in the plan's price. The browser's callback
// confirms the payment, the platform webhook and a look back on the studio's next load are the fallbacks; each starts
// the AI's build at once. The tax invoice waits for the store (the wizard has no tenant yet): submission issues it, one
// per payment (platform_invoices kind site_design).

/** India pays in rupees with GST, abroad by card; 'ask' while international billing is off (built after approval). */
export type DesignPay = 'india' | 'card' | 'ask'

export interface DesignQuoteLine {
  listInr: number
  priceInr: number
  /** A theme paid for first counts toward the AI's design. */
  creditInr: number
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

export async function designPay(ownerId: string): Promise<DesignPay> {
  if ((await ownerDraftRegion(ownerId)).isIndia) return 'india'
  return (await intlBillingEnabled()) ? 'card' : 'ask'
}

const paidFor = (s: StudioSession | null, kind: DesignKind) =>
  (s?.design_payments ?? []).filter(p => p.paidAt && p.kind === kind).reduce((n, p) => n + Number(p.inr || 0), 0)

const r2 = (n: number) => Math.round(n * 100) / 100

function line(kind: DesignKind, india: boolean, s: StudioSession | null): DesignQuoteLine {
  const { listInr, priceInr } = DESIGN_PRICES[kind]
  const creditInr = kind === 'ai' ? Math.min(priceInr, paidFor(s, 'theme')) : 0
  const totalInr = priceInr - creditInr
  // 18% GST inside the price, as in the plan's invoice.
  return { listInr, priceInr, creditInr, gstInr: india ? r2((totalInr * 18) / 118) : 0, totalInr }
}

const OPEN_MS = 24 * 3600_000
/** The newest order still open for this design at this price (the last day's). */
const openOrder = (s: StudioSession, kind: DesignKind, inr: number) =>
  [...(s.design_payments ?? [])].reverse().find(p => !p.payment && p.kind === kind && p.inr === inr && Date.now() - Date.parse(p.at) < OPEN_MS)

export async function designQuote(ownerId: string, s: StudioSession | null): Promise<DesignQuote> {
  const pay = await designPay(ownerId)
  return { pay, ai: line('ai', pay === 'india', s), theme: line('theme', pay === 'india', s) }
}

/** Whether a ready-made theme may be applied: paid for (an AI design covers it), promised free, the free generation
 *  used before payment moved here, or not payable online. */
export async function themeAllowed(ownerId: string, s: StudioSession): Promise<boolean> {
  if (s.product !== 'store' || designPaid(s) || s.free_promised_at || s.free_used_at) return true
  return (await designPay(ownerId)) === 'ask'
}

/** A Razorpay order for the design, recorded on the session before checkout opens. */
export async function createDesignOrder(
  ownerId: string,
  s: StudioSession,
  kind: DesignKind,
  theme?: string
): Promise<{ ok: true; orderId: string; amount: number; currency: string; keyId: string | undefined } | Fail> {
  if (s.product !== 'store') return no('Only a store’s design is paid for here.', 400)
  const paid = designPaid(s)
  if (paid === 'ai' || (kind === 'theme' && paid === 'theme')) return no('Already paid for.', 409, 'paid')
  if (s.free_promised_at) return no('This design is built free once the plan is paid.', 409, 'promised')
  if (kind === 'ai' && (s.free_used_at || !s.direction)) return no('Pick a look first.', 409, 'not_ready')
  const pay = await designPay(ownerId)
  if (pay === 'ask') return no('Online payment from your country is not open yet.', 409, 'pay_offline')
  const q = line(kind, pay === 'india', s)
  const amount = Math.round(q.totalInr * 100)
  const keyId = async () => (await centralRazorpay())?.key_id
  // A second click or tab pays the order already open: Razorpay takes one payment an order.
  const open = openOrder(s, kind, q.totalInr)
  if (open) {
    if (await settleIfPaid(s.id, open.order)) return no('Already paid for.', 409, 'paid')
    return { ok: true, orderId: open.order, amount, currency: PLATFORM_ORDER_CURRENCY, keyId: await keyId() }
  }
  const notes: Record<string, string> = { purpose: 'site_design', owner_id: ownerId, session_id: s.id, kind, price_inr: String(q.totalInr), gst_inr: String(q.gstInr) }
  if (theme) notes.theme = theme
  const order = await createPlatformOrder({
    amount,
    receipt: `sdes-${s.id.slice(0, 8)}-${Date.now().toString(36)}`.slice(0, 40),
    notes,
  })
  await addDesignOrder(s.id, { order: order.id, kind, ...(theme ? { theme } : {}), inr: q.totalInr, gst: q.gstInr, at: new Date().toISOString() })
  return { ok: true, orderId: order.id, amount: Number(order.amount), currency: String(order.currency), keyId: await keyId() }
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
 * payment for is settled now, so the build starts without waiting for the webhook. The last day's two newest orders.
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

/** Marks the order paid (once, whoever comes first) and starts what it bought: the AI's build, the invoice if the store exists. */
async function settleDesignPayment(sessionId: string, orderId: string, paymentId: string): Promise<StudioSession | null> {
  const marked = await markDesignPaid(sessionId, orderId, paymentId)
  if (!marked) return getStudioSessionById(sessionId)
  if (marked.tenant_id) invoiceDesignPayments(marked, marked.tenant_id)
  const bought = marked.design_payments.find(x => x.order === orderId)
  if (bought?.kind === 'ai' && !marked.free_used_at) {
    const started = await startSavedDesign(marked).catch(err => (console.error('[studio] the paid design did not start:', (err as Error).message), false))
    if (started) return getStudioSessionById(sessionId)
  }
  return marked
}

/** Jeffi's tax invoice for each design payment; idempotent per payment (platform_invoices kind, external_ref). */
export function invoiceDesignPayments(s: StudioSession, tenantId: string): void {
  for (const p of s.design_payments ?? []) {
    if (!p.payment || !(p.inr > 0)) continue
    issuePlatformInvoiceLater({
      tenantId,
      kind: 'site_design',
      externalRef: p.payment,
      description: p.kind === 'ai' ? 'AI site design' : 'Ready-made site theme',
      // As the plan's invoice: the same SAC, GST inside what was paid.
      sac: '998315',
      amountInr: p.inr,
      pricesIncludeGst: true,
    })
  }
}

/** At submission: the store now exists, so the design paid for in Your site gets its invoice. */
export async function invoiceStoreDesign(ownerId: string, tenantId: string): Promise<void> {
  const s = await getStudioSession(ownerId).catch(() => null)
  if (s) invoiceDesignPayments(s, tenantId)
}
