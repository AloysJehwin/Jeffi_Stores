import { cardDisplayConfig, razorpayDisplayConfig } from '@/components/payments/razorpay-display'
import { studioGet, studioPost, type DesignQuote, type StudioView } from './api'

// A store's site design, paid for in Your site (lib/site-studio/design-payment.ts): an order, Razorpay's checkout, then
// the server's confirmation, which starts the AI's build at once. The platform webhook confirms a payment too, so one
// whose confirmation never got back from here still counts.

export type DesignKind = 'ai' | 'theme'

interface DesignOrder {
  orderId: string
  amount: number
  currency: string
  keyId?: string
}
interface RazorpayPaid {
  razorpay_order_id: string
  razorpay_payment_id: string
  razorpay_signature: string
}

/** The design is built free once the plan is paid: promised before payment moved here, or from abroad while online
 *  payment there is off. */
export const waitsForPlan = (v: StudioView | null) => !!v?.allowance.afterPayment || (!!v?.allowance.payFirst && v.quote?.pay === 'ask')

/** The AI's design is paid for here first (a brand-new owner too, before the studio is started). */
export const paysHere = (v: StudioView | null) => !!v?.quote && v.quote.pay !== 'ask' && (v.session ? !!v.allowance.payFirst : true)

/** A ready-made theme still to be paid for before it is applied (the server's themeAllowed). */
export function themeUnpaid(v: StudioView | null): boolean {
  const s = v?.session
  return !!v?.quote && v.quote.pay !== 'ask' && !s?.design_paid_at && !s?.free_promised_at && !s?.free_used_at
}

function loadCheckout(): Promise<void> {
  if ((window as any).Razorpay) return Promise.resolve()
  return new Promise((res, rej) => {
    const s = document.createElement('script')
    s.src = 'https://checkout.razorpay.com/v1/checkout.js'
    s.onload = () => res()
    s.onerror = () => rej(new Error('checkout'))
    document.body.appendChild(s)
  })
}

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

/**
 * Pays for the design at the price shown (`total`): the studio once paid, or null when the owner closed the checkout.
 * Free with a coupon, it is theirs without one. Throws the server's StudioError (code paid, promised, not_ready,
 * price_changed, pay_offline…), or Error('checkout') when the checkout could not load.
 */
export async function payForDesign(kind: DesignKind, opts: { pay: DesignQuote['pay']; total: number; description: string; theme?: string }): Promise<StudioView | null> {
  const o = await studioPost<DesignOrder | StudioView>('pay', { action: 'order', kind, total: opts.total, ...(opts.theme ? { theme: opts.theme } : {}) })
  if (!('orderId' in o)) return o
  await loadCheckout()
  const paid = await new Promise<RazorpayPaid | null>(res => {
    const rz = new (window as any).Razorpay({
      key: o.keyId,
      amount: o.amount,
      currency: o.currency,
      order_id: o.orderId,
      name: 'Jeffi Commerce',
      description: opts.description,
      theme: { color: '#7b1e3a' },
      // A bank transfer lands later; the build starts with the payment.
      config: opts.pay === 'card' ? cardDisplayConfig() : razorpayDisplayConfig({ hideUpi: false, hideBankTransfer: true }),
      handler: (p: RazorpayPaid) => res(p),
      modal: { ondismiss: () => res(null) },
    })
    rz.open()
  })
  if (!paid) return null
  try {
    return await studioPost<StudioView>('pay', { action: 'verify', ...paid })
  } catch (e) {
    // Paid, but not confirmed from here: the webhook confirms it, usually within seconds.
    for (let i = 0; i < 4; i++) {
      await wait(3000)
      const v = await studioGet().catch(() => null)
      if (v?.allowance.designPaid === 'ai' || v?.allowance.designPaid === kind) return v
    }
    throw e
  }
}
