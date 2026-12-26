import { NextRequest, NextResponse } from 'next/server'
import { ownOrderSql } from '@jeffi/api-contracts'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { queryOne, queryMany } from '@/lib/shared/db'
import { fromPortal } from '@/lib/orders/order-owner'
import { returnChargeFor } from '@/lib/orders/return-charge'
import { createReturnRequest, monthlyLimitApplies, RETURNABLE_ORDER_STATUSES, WITHDRAWAL_REASON, withdrawalUntil } from '@/lib/orders/returns'
import { presignStoredUrl } from '@/lib/shared/s3'
import { getLocale, getTranslations } from 'next-intl/server'
import { orderErrorText } from '../../_lib/order-error-text'
import { returnableLineSums } from '../../_lib/return-lines'
import { isPaid } from '@/lib/orders/unpaid'
import { refundedFor, wholeWithdrawal } from '@/lib/payments/refund'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { isEuropeanStore } from '@/lib/legals/europe'
import { recordReturnWithdrawal } from '@/lib/orders/withdrawal'

const europe = async () => isEuropeanStore((await getStoreRegion()).country)

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations('account')
  try {
    const { id } = await params
    const authUser = await authenticateUser(request)
    if (!authUser) return NextResponse.json({ error: t('errors.orders.unauthorized') }, { status: 401 })

    const returnRequest = await queryOne(
      `SELECT rr.*, (SELECT total_amount FROM orders WHERE id = rr.order_id) AS order_total,
              (SELECT payment_status FROM orders WHERE id = rr.order_id) AS order_payment_status,
              (SELECT COALESCE(po.payment_status, o.payment_status) FROM orders o LEFT JOIN orders po ON po.id = o.original_order_id
                WHERE o.id = rr.order_id) AS paying_status
         FROM return_requests rr WHERE rr.order_id = $1 AND rr.user_id = $2 ORDER BY rr.created_at DESC LIMIT 1`,
      [id, authUser.userId]
    )

    if (returnRequest && Array.isArray(returnRequest.image_urls))
      returnRequest.image_urls = await Promise.all(returnRequest.image_urls.map((u: string) => presignStoredUrl(u)))

    let returnItems = null
    if (returnRequest) {
      returnItems = await queryMany(
        `SELECT * FROM return_request_items WHERE return_request_id = $1 ORDER BY created_at`,
        [returnRequest.id]
      )
    }

    const monthlyCount = await queryOne(
      `SELECT COUNT(*) AS cnt
       FROM return_requests rr
       WHERE rr.user_id = $1
         AND rr.status NOT IN ('rejected')
         AND DATE_TRUNC('month', rr.created_at) = DATE_TRUNC('month', NOW())`,
      [authUser.userId]
    )
    const monthlyLimitReached =
      parseInt(monthlyCount?.cnt || '0', 10) >= parseInt(process.env.MONTHLY_RETURN_LIMIT || '1', 10) && (await monthlyLimitApplies())

    // The return form's sums: what each line of a delivered order (also one whose return was refused) gives back when all of it is sent back.
    const order = await queryOne(
      `SELECT id, status, currency, prices_include_tax, discount_amount, business_discount_amount, total_amount, original_order_id
         FROM orders WHERE id = $1 AND ${ownOrderSql('orders', '$2', fromPortal(authUser, request))}`,
      [id, authUser.userId]
    )
    const returnableLines = order && RETURNABLE_ORDER_STATUSES.includes(order.status) ? await returnableLineSums(order).catch(() => null) : null

    // The return charge comes off a refund once per return, when it is closed: the form names it before the request.
    const refundAsked = returnRequest?.type === 'refund' && Array.isArray(returnItems) && returnItems.length > 0
    const returnStandardCharge = returnableLines || refundAsked ? await returnChargeFor(id).catch(() => 0) : 0

    // Refund breakdown so the customer sees the actual amount and, when the return charge covers
    // it, an explanation instead of a bare "refund processed".
    let refundBreakdown: { grossRefund: number; charge: number; netRefund: number } | null = null
    // After a withdrawal from the whole order (stores in Europe) everything paid goes back, the delivery included.
    const whole = refundAsked && order ? await wholeWithdrawal(order, returnRequest).catch(() => null) : null
    if (whole) refundBreakdown = { grossRefund: whole.amount, charge: 0, netRefund: whole.amount }
    else if (refundAsked) {
      // A request stored before its discount counted can ask for more than the order cost.
      const asked = returnItems!.reduce((s: number, i: any) => s + (parseFloat(i.refund_amount) || 0), 0)
      const cost = parseFloat(returnRequest.order_total)
      const grossRefund = Number.isFinite(cost) ? Math.min(asked, cost) : asked
      const charge = Math.min(returnStandardCharge, grossRefund)
      const netRefund = Math.max(0, Math.round((grossRefund - returnStandardCharge) * 100) / 100)
      refundBreakdown = { grossRefund, charge, netRefund }
    }

    // Whether the money went back: a gateway refund, or one the store recorded, marks the order refunded.
    const refundSent = returnRequest?.type === 'refund' ? returnRequest.order_payment_status === 'refunded' : null
    // A refund return closed on an order nothing was paid for: nothing is owed.
    const nothingPaid = returnRequest?.type === 'refund' && returnRequest.status === 'completed' && !isPaid(returnRequest.paying_status)
    // Stores in Europe name what really went back for the return once any did, else the whole withdrawal's sum.
    const named = !!whole || (refundAsked && !!order && (await europe()))
    const back = named ? await refundedFor(order, returnRequest).catch(() => 0) : 0
    const refundTotal = back > 0 ? back : (whole?.amount ?? null)
    // The form's refund when every line goes back after a withdrawal on record: everything paid, the delivery included.
    const wholeRefund = returnableLines && order ? ((await wholeWithdrawal(order, null).catch(() => null))?.amount ?? null) : null
    // A store in Europe's 14 days: the form offers a withdrawal (no reason, no photo); every line back is everything paid.
    const withdrawalOpen = returnableLines && order ? await withdrawalUntil(order.id).catch(() => null) : null
    const withdrawalRefund = withdrawalOpen && order ? ((await wholeWithdrawal(order, null, true).catch(() => null))?.amount ?? null) : null

    return NextResponse.json({
      returnRequest: returnRequest || null,
      returnItems: returnItems || [],
      monthlyLimitReached,
      refundBreakdown,
      refundSent,
      nothingPaid,
      returnableLines,
      returnCharge: returnableLines ? returnStandardCharge : null,
      refundTotal,
      wholeRefund,
      withdrawalUntil: withdrawalOpen,
      withdrawalRefund,
    })
  } catch (err) {
    return NextResponse.json({ error: t('errors.orders.failed') }, { status: 500 })
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations('account')
  try {
    const { id } = await params
    const authUser = await authenticateUser(request)
    if (!authUser) return NextResponse.json({ error: t('errors.orders.unauthorized') }, { status: 401 })

    const r = await createReturnRequest(authUser.userId, id, await request.json(), fromPortal(authUser, request))
    if (!r.ok) return NextResponse.json({ error: await orderErrorText(r.error) }, { status: r.status })
    // Asked as a withdrawal: recorded and confirmed as the withdrawal page does; the request stands either way.
    if (r.returnRequest?.reason === WITHDRAWAL_REASON)
      await recordReturnWithdrawal(String(r.returnRequest.id), await getLocale(), await getStoreRegion()).catch(err => console.error('[return] withdrawal', err))
    return NextResponse.json({ returnRequest: r.returnRequest }, { status: 201 })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || t('errors.orders.returnCreateFailed') }, { status: 500 })
  }
}
