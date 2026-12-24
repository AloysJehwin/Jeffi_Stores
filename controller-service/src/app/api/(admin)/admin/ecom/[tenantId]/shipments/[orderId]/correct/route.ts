import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { controllerHostRefusal } from '@/lib/controller-auth/gate'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { parseBody } from '@/lib/shared/validate'
import { getTenant, lookupTenantContextById } from '@/lib/tenant-registry'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { queryOne, query } from '@/lib/shared/db'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { settleDelhiveryCostToWallet, correctWalletDebitForAwb, ownsCarrier } from '@/lib/payments/wallet'
import { controllerApi } from '@/lib/i18n/api-text'
import { moneyText } from '@/lib/orders/store-money'

export const dynamic = 'force-dynamic'

// Platform-admin correction of a shipment's real Delhivery charge from the tenant-detail page on
// admin.jeffistores.in. The per-order delivery-charge route derives the tenant from ALS, which is the
// platform on this host — so we resolve the target tenant's context by id and run the tenant-DB
// update + wallet movement inside it. First set (no delhivery_billed_at) settles one-shot; a
// re-price (already billed) posts a net wallet adjustment via correctWalletDebitForAwb.
const Schema = z.object({
  chargedAmount: z.number().nonnegative().max(1_000_000),
  proofNote: z.string().trim().min(1).max(500),
})

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ tenantId: string; orderId: string }> }
) {
  const refused = await controllerHostRefusal(request)
  if (refused) return refused
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isPlatformAdmin(admin.role)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const { tenantId, orderId } = await params
  const tenant = await getTenant(tenantId)
  if (!tenant) return NextResponse.json({ error: await controllerApi('tenantNotFound') }, { status: 404 })
  const parsed = parseBody(Schema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const { chargedAmount, proofNote } = parsed.data

  const ctx = await lookupTenantContextById(tenantId).catch(() => null)
  if (!ctx) return NextResponse.json({ error: 'Tenant has no active database to correct against.' }, { status: 409 })

  const result = await runWithTenantContext(ctx, async () => {
    const order = await queryOne<{
      awb_number: string | null
      shipping_provider: string | null
      order_number: string | null
      shipping_amount: string | null
      delhivery_billed_at: string | null
      currency: string | null
    }>(
      `SELECT awb_number, shipping_provider, order_number, shipping_amount, delhivery_billed_at, currency
         FROM orders WHERE id = $1`,
      [orderId]
    )
    if (!order) return { status: 404 as const, error: 'Order not found' }
    if (!order.awb_number) return { status: 400 as const, error: 'Order has no AWB' }
    const carrier = order.shipping_provider === 'shiprocket' ? ('shiprocket' as const) : ('delhivery' as const)
    // The carrier's own account bills a store that ships on it directly: no wallet movement applies.
    if (ownsCarrier(tenant, carrier)) {
      return { status: 409 as const, error: `Own-${carrier === 'shiprocket' ? 'Shiprocket' : 'Delhivery'} shipments are billed by the carrier directly; no wallet correction applies.` }
    }

    const isCorrection = order.delhivery_billed_at != null
    const walletNote = `Delhivery charge ${isCorrection ? 'correction' : 'set'} — AWB ${order.awb_number} — ${proofNote}`

    let settled = true
    if (chargedAmount > 0 || isCorrection) {
      if (isCorrection) {
        const res = await correctWalletDebitForAwb({
          tenantId,
          awb: order.awb_number,
          orderRef: order.order_number,
          newAmountInr: chargedAmount,
          note: walletNote,
          carrier,
        }).catch(() => ({ ok: false as const, error: 'wallet correction failed' }))
        settled = res.ok
      } else {
        settled = await settleDelhiveryCostToWallet({
          tenantId,
          awb: order.awb_number,
          orderRef: order.order_number,
          amountInr: chargedAmount,
          carrier,
        }).catch(() => false)
      }
    }

    await query(
      `UPDATE orders SET
         delhivery_billed_amount = $2,
         delhivery_billed_at     = CASE WHEN $3 THEN NOW() ELSE delhivery_billed_at END,
         delhivery_extra_charge  = ROUND(($2 - COALESCE(shipping_amount, 0))::numeric, 2),
         updated_at              = NOW()
       WHERE id = $1`,
      [orderId, chargedAmount, settled]
    )

    return {
      status: 200 as const,
      quoted: Number(order.shipping_amount ?? 0),
      currency: order.currency,
      awb: order.awb_number,
      isCorrection,
    }
  }).catch(() => ({ status: 500 as const, error: 'Correction failed' }))

  if (result.status !== 200) {
    return NextResponse.json({ error: result.error }, { status: result.status })
  }

  await logAdminAudit({
    adminId: admin.adminId,
    action: 'update',
    entityType: 'order',
    entityId: orderId,
    // The carrier's charge is Jeffi's, in rupees; the quote is the order's shipping, in its currency.
    summary: `Delivery charge ${result.isCorrection ? 'corrected' : 'set'} to ${moneyText(chargedAmount, null)} (quoted ${moneyText(result.quoted, result.currency)}) for tenant ${tenant.slug}`,
    diff: { delhivery_billed_amount: { from: null, to: chargedAmount } },
    metadata: { tenantId, awb: result.awb, source: 'platform-admin', correction: result.isCorrection, proofNote },
    request,
  }).catch(() => {})

  return NextResponse.json({
    ok: true,
    charged: chargedAmount,
    quoted: result.quoted,
    difference: Math.round((chargedAmount - result.quoted) * 100) / 100,
  })
}
