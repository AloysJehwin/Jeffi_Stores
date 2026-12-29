import { MixedCurrency } from '@jeffi/pricing'
import { rechargeWallet } from '@/lib/payments/wallet'
import { issuePlatformInvoiceLater } from './platform-invoice'
import { topupAmounts } from './topup-amounts'

// Wallet top-ups: 18% GST is charged on top of the credit (pay ₹1180 → ₹1000 balance) and a tax
// invoice is issued. Used by the ecom console, the store admin and the Razorpay webhook fallback. A store paying in its
// own currency pays the credit alone in it (notes currency/credit_minor/per_inr) and sees exactly that added.

export { topupAmounts } from './topup-amounts'
const r2 = (n: number) => Math.round(n * 100) / 100

export function topupNotes(tenant: { id: string; slug?: string | null }, creditInr: number, india = true, own?: { currency: string; minor: number; perInr: number }) {
  const a = topupAmounts(creditInr, india)
  return {
    purpose: 'wallet_topup', tenant_id: tenant.id, tenant_slug: tenant.slug ?? '', credit_inr: String(a.credit), gst_inr: String(a.gst),
    ...(own ? { currency: own.currency, credit_minor: String(own.minor), per_inr: String(own.perInr) } : {}),
  }
}

/** Credit a paid top-up (idempotent on the payment id) and issue its invoice. `paidPaise` counts `currency`, the payment's. */
export async function creditTopup(p: { tenantId: string; paymentId: string; paidPaise: number; currency?: string; notes?: Record<string, unknown> | null }) {
  const noted = String(p.notes?.currency ?? '').trim().toUpperCase() || 'INR'
  const paidIn = (p.currency ?? noted).trim().toUpperCase()
  if (paidIn !== noted) {
    const e = new MixedCurrency(noted, paidIn, `top-up ${p.paymentId}`)
    console.error(`[wallet] ${p.tenantId}: ${e.message}`)
    return { ok: false as const, error: e.message }
  }
  if (noted !== 'INR') return creditOwnTopup(p, noted)
  const paid = r2(Number(p.paidPaise) / 100)
  // Orders made before GST-on-top carry no credit_inr: the whole payment was the credit.
  const credit = Number(p.notes?.credit_inr) > 0 ? Math.min(Number(p.notes!.credit_inr), paid) : paid
  const r = await rechargeWallet({ tenantId: p.tenantId, amountInr: credit, note: `Razorpay top-up ${p.paymentId}`, externalRef: p.paymentId })
  if (r.ok && Number(p.notes?.credit_inr) > 0) {
    issuePlatformInvoiceLater({
      tenantId: p.tenantId, kind: 'wallet_topup', externalRef: p.paymentId, sac: '998315',
      description: `Jeffi wallet top-up (prepaid platform credit ₹${credit.toLocaleString('en-IN')})`,
      amountInr: credit, pricesIncludeGst: false, credited: credit,
    })
  }
  return r
}

/** Paid in the store's own currency: the shown balance goes up by exactly what was asked, never more than was paid. */
async function creditOwnTopup(p: { tenantId: string; paymentId: string; paidPaise: number; notes?: Record<string, unknown> | null }, currency: string) {
  const minor = Math.min(Number(p.notes?.credit_minor) || 0, Number(p.paidPaise) || 0)
  return rechargeWallet({ tenantId: p.tenantId, amountInr: Number(p.notes?.credit_inr) || 0, own: { currency, minor }, note: `Razorpay top-up ${p.paymentId}`, externalRef: p.paymentId })
}
