import { NextRequest, NextResponse } from 'next/server'
import { ownerApi } from '@controller/lib/ecom/owner-api'
import { getCentralRazorpay } from '@/lib/payments/razorpay'
import { centralRazorpay } from '@/lib/integrations/central'
import { topupAmounts, topupNotes } from '@/lib/billing/topup'
import { controllerApi } from '@/lib/i18n/api-text'
import { platformPay } from '@controller/lib/region/intl-billing'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const ctx = await ownerApi(request)
  if (ctx instanceof NextResponse) return ctx
  const body = await request.json().catch(() => ({}))
  const amountInr = Number(body?.amountInr)
  if (!(amountInr >= 100)) return NextResponse.json({ error: 'Minimum top-up is ₹100' }, { status: 400 })
  const pay = await platformPay(ctx.tenant.id)
  if (pay === 'ask') return NextResponse.json({ error: await controllerApi('topUpAbroad') }, { status: 409 })
  const india = pay === 'india'
  try {
    const a = topupAmounts(amountInr, india)
    const order = await (await getCentralRazorpay()).orders.create({
      amount: Math.round(a.total * 100),
      currency: 'INR',
      receipt: `wtop-${ctx.tenant.id.slice(0, 8)}-${Date.now().toString(36)}`.slice(0, 40),
      notes: topupNotes(ctx.tenant, amountInr, india),
    })
    return NextResponse.json({ orderId: order.id, amount: order.amount, currency: order.currency, keyId: (await centralRazorpay())?.key_id, credit: a.credit, gst: a.gst, total: a.total })
  } catch (e: any) {
    return NextResponse.json({ error: e?.error?.description || e?.message || 'Could not create order' }, { status: 500 })
  }
}
