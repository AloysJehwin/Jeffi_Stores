import { NextRequest, NextResponse } from 'next/server'
import { formatMoney } from '@jeffi/i18n'
import { RUPEE, inrOfMinor, minorDigits } from '@jeffi/pricing'
import { ownerApi } from '@controller/lib/ecom/owner-api'
import { getCentralRazorpay } from '@/lib/payments/razorpay'
import { centralRazorpay } from '@/lib/integrations/central'
import { topupAmounts, topupNotes } from '@/lib/billing/topup'
import { controllerApi } from '@/lib/i18n/api-text'
import { CurrencyNotCharged, logRefusal } from '@controller/lib/billing/currency'
import { topupChoices, topupTerms, type OwnRate } from '@controller/lib/billing/wallet-currency'

export const dynamic = 'force-dynamic'

const receipt = (tenantId: string) => `wtop-${tenantId.slice(0, 8)}-${Date.now().toString(36)}`.slice(0, 40)

/** The currency a body asks in: the one it names, else rupees for amountInr and the store's own for amount. */
function askedIn(body: any, own: OwnRate | null): string | null {
  if (typeof body?.currency === 'string' && body.currency.trim()) return body.currency.trim().toUpperCase()
  if (body?.amountInr != null) return RUPEE
  if (body?.amount != null) return own?.currency ?? null
  return own?.currency ?? RUPEE
}

export async function POST(request: NextRequest) {
  const ctx = await ownerApi(request)
  if (ctx instanceof NextResponse) return ctx
  const body = await request.json().catch(() => ({}))
  // The Wallet page reads the same terms: what it offers is what is charged here.
  const { pay, terms, own } = await topupTerms(ctx.tenant.id)
  if (pay === 'ask') return NextResponse.json({ error: await controllerApi('topUpAbroad') }, { status: 409 })
  // A store paying the platform in its own currency tops up in it: the credit alone, no GST.
  if (own && !terms!.chargeable) {
    logRefusal(ctx.tenant.id, new CurrencyNotCharged(own.currency))
    return NextResponse.json({ error: await controllerApi('topUpAbroad') }, { status: 409 })
  }
  // A page loaded before the store's currency changed asks in the old one: nothing is charged, the page is read again.
  if (askedIn(body, own) !== (own?.currency ?? RUPEE)) return NextResponse.json({ error: await controllerApi('topUpReload'), code: 'reload' }, { status: 409 })
  if (own) return ownOrder(ctx.tenant, own, Number(body?.amount))
  const amountInr = Number(body?.amountInr)
  if (!(amountInr >= 100)) return NextResponse.json({ error: 'Minimum top-up is ₹100' }, { status: 400 })
  const india = pay === 'india'
  try {
    const a = topupAmounts(amountInr, india)
    const order = await (await getCentralRazorpay()).orders.create({
      amount: Math.round(a.total * 100),
      currency: 'INR',
      receipt: receipt(ctx.tenant.id),
      notes: topupNotes(ctx.tenant, amountInr, india),
    })
    return NextResponse.json({ orderId: order.id, amount: order.amount, currency: order.currency, keyId: (await centralRazorpay())?.key_id, credit: a.credit, gst: a.gst, total: a.total })
  } catch (e: any) {
    return NextResponse.json({ error: e?.error?.description || e?.message || 'Could not create order' }, { status: 500 })
  }
}

async function ownOrder(tenant: { id: string; slug?: string | null }, own: OwnRate, amount: number) {
  const { min } = topupChoices(own)
  if (!(amount >= min)) return NextResponse.json({ error: `Minimum top-up is ${formatMoney(min, { currency: own.currency })}` }, { status: 400 })
  const unit = 10 ** minorDigits(own.currency)
  const minor = Math.round(amount * unit)
  try {
    // The version travels in the notes and is fixed when the payment arrives (store-core billing/topup.ts).
    const order = await (await getCentralRazorpay()).orders.create({
      amount: minor,
      currency: own.currency,
      receipt: receipt(tenant.id),
      notes: topupNotes(tenant, inrOfMinor(minor, own), false, { currency: own.currency, minor, perInr: own.perInr, inrRate: own.inrRate, setId: own.setId }),
    })
    return NextResponse.json({ orderId: order.id, amount: order.amount, currency: order.currency, keyId: (await centralRazorpay())?.key_id, credit: minor / unit, gst: 0, total: minor / unit })
  } catch (e: any) {
    return NextResponse.json({ error: e?.error?.description || e?.message || 'Could not create order' }, { status: 500 })
  }
}
