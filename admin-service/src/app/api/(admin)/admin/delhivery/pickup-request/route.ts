import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany, queryOne, query } from '@/lib/shared/db'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { getBusinessValues } from '@/lib/catalog/site-controls'
import { getProvider, isProviderId } from '@/lib/shipping/providers'
import { TrackingError } from '@/lib/shipping/tracking-types'
import { resolveShippingAccount } from '@/lib/shipping/delhivery-account'
import { walletBlocksShipment, chargeDeliveryEstimate } from '@/lib/payments/wallet'
import { EXCLUDE_STATUSES, loadPickupLists } from '@/lib/shipping/delhivery-pickups'
import { adminApi } from '@/lib/i18n/api-text'

export async function GET(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'delhivery:read'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    // ?poll=<db_id> — fetch live AWB status for a specific pickup request
    const pollId = request.nextUrl.searchParams.get('poll')
    if (pollId) {
      const req = await queryOne<{ id: string; awbs: string[]; pickup_status: string; provider: string | null }>(
        `SELECT id, awbs, pickup_status, provider FROM delhivery_pickup_requests WHERE id = $1`,
        [pollId]
      )
      if (!req) return NextResponse.json({ error: await adminApi('notFound') }, { status: 404 })

      if (req.awbs.length === 0) return NextResponse.json({ pickup_status: req.pickup_status, updated: false })

      let polled
      try {
        polled = await getProvider(req.provider).pickupStatus(req.awbs, await billingTenantId())
      } catch (e) {
        if (e instanceof TrackingError) {
          const key = e.status === 503 ? 'trackingServiceNotConfigured' : 'trackingUnavailable'
          return NextResponse.json({ error: await adminApi(key) }, { status: e.status })
        }
        throw e
      }
      const { pickedUp: anyPickedUp, rescheduledDate } = polled

      let newStatus = req.pickup_status
      if (anyPickedUp && req.pickup_status === 'pending') {
        await query(`UPDATE delhivery_pickup_requests SET pickup_status = 'picked_up' WHERE id = $1`, [pollId])
        newStatus = 'picked_up'
      } else if (rescheduledDate && req.pickup_status === 'pending') {
        await query(`UPDATE delhivery_pickup_requests SET pickup_status = 'rescheduled' WHERE id = $1`, [pollId])
        newStatus = 'rescheduled'
      }

      return NextResponse.json({ pickup_status: newStatus, rescheduledDate, updated: newStatus !== req.pickup_status })
    }

    const carrier = request.nextUrl.searchParams.get('provider')
    return NextResponse.json(await loadPickupLists(isProviderId(carrier) ? carrier : null))
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'delhivery:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const body = await request.json()
    const { id, pickup_status, add_awb_order_id } = body

    if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })

    if (add_awb_order_id) {
      const order = await queryMany(
        `
        SELECT id, awb_number, order_number, shipping_amount, shipping_provider FROM orders
        WHERE id = $1
          AND awb_number IS NOT NULL
          -- only onto a pickup with the same carrier
          AND shipping_provider = (SELECT COALESCE(provider, 'delhivery') FROM delhivery_pickup_requests WHERE id = $${EXCLUDE_STATUSES.length + 2})
          AND payment_status = 'paid'
          AND status NOT IN (${EXCLUDE_STATUSES.map((_, i) => `$${i + 2}`).join(', ')})
          AND awb_number NOT IN (
            SELECT UNNEST(awbs) FROM delhivery_pickup_requests
            WHERE pickup_status IN ('pending', 'picked_up')
          )
      `,
        [add_awb_order_id, ...EXCLUDE_STATUSES, id]
      )

      if (!order || order.length === 0) {
        return NextResponse.json({ error: 'Order not eligible to add to pickup' }, { status: 422 })
      }

      const awb = (order[0] as any).awb_number as string

      // Charged at AWB creation; this only catches an AWB that never got its hold (legacy).
      const addTenantId = await billingTenantId()
      const addCarrier = isProviderId((order[0] as any).shipping_provider) ? (order[0] as any).shipping_provider : 'delhivery'
      if (await walletBlocksShipment(addTenantId, addCarrier).catch(() => true)) {
        return NextResponse.json(
          { error: 'Wallet balance is below the minimum. Recharge the wallet before adding to a pickup.' },
          { status: 402 }
        )
      }
      const held = await chargeDeliveryEstimate({
        tenantId: addTenantId,
        carrier: addCarrier,
        items: [
          {
            awb,
            orderRef: (order[0] as any).order_number,
            estimateInr: Number((order[0] as any).shipping_amount) || 0,
          },
        ],
      })
      if (!held.ok) return NextResponse.json({ error: held.error }, { status: 402 })

      await query(
        `UPDATE delhivery_pickup_requests
         SET awbs = array_append(awbs, $1), awb_count = awb_count + 1
         WHERE id = $2 AND pickup_status = 'pending'`,
        [awb, id]
      )

      return NextResponse.json({ success: true, awb })
    }

    if (!['pending', 'picked_up', 'failed'].includes(pickup_status)) {
      return NextResponse.json({ error: 'Invalid pickup_status' }, { status: 400 })
    }

    await query(`UPDATE delhivery_pickup_requests SET pickup_status = $1 WHERE id = $2`, [pickup_status, id])

    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'delhivery:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const tenantId = await billingTenantId()

    const bv = await getBusinessValues()

    const body = await request.json()
    const { orderIds, pickupDate, pickupLocation: requestedLocation } = body
    const provider = getProvider(isProviderId(body.provider) ? body.provider : 'delhivery')
    // An own Shiprocket account is billed by Shiprocket, so no wallet hold applies to it.
    const walletApplies =
      provider.id === 'delhivery' || (await resolveShippingAccount(tenantId, provider.id).then(a => a.ok && a.mode === 'platform').catch(() => true))

    let pickupLocation = bv.pickupLocation
    if (requestedLocation) {
      const known = await provider.pickupLocations.list(tenantId).catch(() => [])
      if (known.some(l => l.name === requestedLocation)) pickupLocation = requestedLocation
    }

    if (!orderIds?.length) return NextResponse.json({ error: 'No orders selected' }, { status: 400 })
    if (!pickupDate || !/^\d{4}-\d{2}-\d{2}$/.test(pickupDate)) {
      return NextResponse.json({ error: 'Invalid pickup date' }, { status: 400 })
    }

    const eligible = await queryMany(
      `
      SELECT id, awb_number, order_number, shipping_amount, provider_shipment_id FROM orders
      WHERE id = ANY($1::uuid[])
        AND shipping_provider = '${provider.id}'
        AND awb_number IS NOT NULL
        AND payment_status = 'paid'
        AND status NOT IN (${EXCLUDE_STATUSES.map((_, i) => `$${i + 2}`).join(', ')})
    `,
      [orderIds, ...EXCLUDE_STATUSES]
    )

    if (!eligible || eligible.length === 0) {
      return NextResponse.json(
        { error: 'No eligible orders found (must have AWB, be paid, not yet shipped/cancelled)' },
        { status: 422 }
      )
    }

    const awbList = eligible.map((o: any) => o.awb_number as string)

    // Charged at AWB creation (no second deduction); AWBs that never got a hold (legacy) are
    // charged now. Own-account stores pass through.
    if (walletApplies) {
      if (await walletBlocksShipment(tenantId, provider.id).catch(() => true)) {
        return NextResponse.json(
          { error: 'Wallet balance is below the minimum. Recharge the wallet before requesting pickups.' },
          { status: 402 }
        )
      }
      const held = await chargeDeliveryEstimate({
        tenantId,
        carrier: provider.id,
        items: eligible.map((o: any) => ({
          awb: o.awb_number,
          orderRef: o.order_number,
          estimateInr: Number(o.shipping_amount) || 0,
        })),
      })
      if (!held.ok) return NextResponse.json({ error: held.error }, { status: 402 })
    }

    const scheduled = await provider.schedulePickup(
      {
        pickupDate,
        pickupLocation,
        awbs: awbList,
        shipmentIds: eligible.map((o: any) => o.provider_shipment_id).filter(Boolean),
      },
      tenantId
    )
    if (!scheduled.ok) {
      if (scheduled.error.includes('API key not configured')) return NextResponse.json({ error: await adminApi('delhiveryApiKeyNotConfigured') }, { status: 503 })
      // NOTE: a rejected pickup does NOT refund. The AWB/shipment still exists and will be picked
      // up another way, so the estimate stays held (reconciled at delivery). The estimate is only
      // refunded when the AWB itself is cancelled (see cancel-shipment).
      return NextResponse.json({ error: scheduled.error, details: scheduled.details }, { status: 422 })
    }
    const data = scheduled.raw
    const pickupId = scheduled.pickupId

    await query(
      `INSERT INTO delhivery_pickup_requests (pickup_id, pickup_date, awb_count, awbs, raw_response, pickup_status, provider)
       VALUES ($1, $2, $3, $4, $5, 'pending', $6)`,
      [pickupId, pickupDate, awbList.length, awbList, JSON.stringify(data), provider.id]
    )

    for (const ord of eligible) {
      await query(
        `UPDATE orders SET status = 'processing', updated_at = NOW() WHERE id = $1 AND status NOT IN ('processing','shipped','delivered')`,
        [ord.id]
      )
    }

    return NextResponse.json({
      pickupId,
      pickupDate,
      orderCount: eligible.length,
      awbs: eligible.map((o: any) => o.awb_number),
      raw: data,
    })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
