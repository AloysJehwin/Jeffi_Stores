import { NextRequest, NextResponse } from 'next/server'
import { runWithAuditActor } from '@/lib/auth/audit-context'
import { query, queryMany } from '@/lib/shared/db'
import { sendOrderStatusUpdate } from '@/lib/email'
import { createAutoTask, completeAutoTask } from '@/lib/shared/auto-tasks'
import { resolveShipmentStatus, isAdvancement, shipmentStatusToSyncType, rankOf } from '@/lib/shipping/shipment-status'
import { restoreOrderStock } from '@/lib/orders/order-stock'
import { notifyOrderDelivered, notifyOutForDelivery } from '@/lib/shared/notify'
import { fetchDelhiveryInvoiceCharges, chargeableGrams } from '@/lib/shipping/delhivery'
import { getProvider } from '@/lib/shipping/providers'
import { applyShipmentUpdate } from '@/lib/shipping/providers/apply-update'
import { getBusinessValues } from '@/lib/catalog/site-controls'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { resolveDelhiveryToken } from '@/lib/integrations/resolve'
import { settleDelhiveryCostToWallet } from '@/lib/payments/wallet'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { applyCourierEdd, extractCourierEdd } from '@/lib/shipping/courier-edd'
import { queueAdsConversion } from '@/lib/google-ads/conversions/queue'
import { buyerContactSql } from '@/lib/marketplace/buyer-contact'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const STATUS_SYNC: Record<
  string,
  {
    orderStatus: string
    setShippedAt?: boolean
    setDeliveredAt?: boolean
    clearAwb?: boolean
    onlyIfCurrent?: string[]
  }
> = {
  PU: { orderStatus: 'shipped', setShippedAt: true, onlyIfCurrent: ['processing', 'confirmed', 'pending'] },
  IT: { orderStatus: 'shipped', setShippedAt: true, onlyIfCurrent: ['processing', 'confirmed', 'pending'] },
  RAD: { orderStatus: 'shipped', setShippedAt: true, onlyIfCurrent: ['processing', 'confirmed', 'pending'] },
  OT: {
    orderStatus: 'out_for_delivery',
    setShippedAt: true,
    onlyIfCurrent: ['processing', 'confirmed', 'pending', 'shipped'],
  },
  OD: {
    orderStatus: 'out_for_delivery',
    setShippedAt: true,
    onlyIfCurrent: ['processing', 'confirmed', 'pending', 'shipped'],
  },
  DISPATCHED: {
    orderStatus: 'out_for_delivery',
    setShippedAt: true,
    onlyIfCurrent: ['processing', 'confirmed', 'pending', 'shipped'],
  },
  DL: {
    orderStatus: 'delivered',
    setDeliveredAt: true,
    onlyIfCurrent: ['out_for_delivery', 'shipped', 'processing', 'confirmed'],
  },
  RTO: { orderStatus: 'shipped', onlyIfCurrent: ['out_for_delivery', 'shipped', 'processing', 'confirmed'] },
  RTRN: { orderStatus: 'shipped', onlyIfCurrent: ['out_for_delivery', 'shipped', 'processing', 'confirmed'] },
  'RTO-IT': { orderStatus: 'shipped', onlyIfCurrent: ['out_for_delivery', 'shipped', 'processing', 'confirmed'] },
  'RTO-OT': {
    orderStatus: 'out_for_delivery',
    onlyIfCurrent: ['out_for_delivery', 'shipped', 'processing', 'confirmed'],
  },
  'RTO-OFD': {
    orderStatus: 'out_for_delivery',
    onlyIfCurrent: ['out_for_delivery', 'shipped', 'processing', 'confirmed'],
  },
  'RTO-DL': { orderStatus: 'returned', clearAwb: true, onlyIfCurrent: ['out_for_delivery', 'shipped', 'processing'] },
}

async function handle(request: NextRequest) {
  if (!verifyCronRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const allOrders = await queryMany<{
    id: string
    awb_number: string
    shipping_provider?: string | null
    status: string
    shipment_status: string | null
    order_number: string
    customer_name: string
    customer_email: string
    user_id: string | null
    payment_mode: string | null
    phone: string | null
    notification_channel: string | null
    shipping_amount: number | null
    delhivery_quoted_weight_kg: number | null
    delhivery_charged_weight_kg: number | null
    delhivery_billed_at: string | null
    gclid: string | null
    gbraid: string | null
    wbraid: string | null
  }>(
    `SELECT o.id, o.awb_number, o.shipping_provider, o.status, o.shipment_status, o.order_number, o.user_id,
            o.payment_mode, o.shipping_amount, o.delhivery_quoted_weight_kg,
            o.delhivery_charged_weight_kg, o.delhivery_billed_at, o.gclid, o.gbraid, o.wbraid,
            o.shipping_address_snapshot->>'postal_code' AS dest_pin,
            COALESCE(u.first_name || ' ' || u.last_name, o.customer_name) AS customer_name,
            COALESCE(u.email, o.customer_email) AS customer_email,
            u.phone, u.notification_channel
     FROM orders o
     LEFT JOIN users u ON u.id = o.user_id
     WHERE o.awb_number IS NOT NULL
       AND ${buyerContactSql()}
       AND (o.status IN ('processing', 'confirmed', 'pending', 'shipped', 'out_for_delivery')
            -- delivered but not yet billed: retry the invoice settlement
            OR (o.status = 'delivered' AND o.delhivery_billed_at IS NULL
                AND o.delivered_at > NOW() - INTERVAL '30 days'))
     ORDER BY o.updated_at DESC`,
    []
  )

  if (allOrders.length === 0) {
    return NextResponse.json({ synced: 0, total: 0 })
  }
  // Each carrier is polled through its own provider (Shiprocket, registry couriers); the Delhivery batch below is unchanged.
  const isOther = (o: { shipping_provider?: string | null }) => !!o.shipping_provider && o.shipping_provider !== 'delhivery'
  const orders = allOrders.filter(o => !isOther(o))
  const otherOrders = allOrders.filter(isOther)

  // Origin pincode is the same for every shipment — resolve once, not per order.
  const originPin = (await getBusinessValues()).delhiveryOriginPincode
  const tenantId = await billingTenantId()

  const DELHIVERY_TOKEN = await resolveDelhiveryToken(tenantId).catch(() => '')
  if (!DELHIVERY_TOKEN && orders.length > 0) {
    return NextResponse.json({ error: await adminApi('delhiveryApiKeyNotConfigured') }, { status: 503 })
  }


  // Bill one AWB on the real (volumetric-aware) weight. 'skipped' when no trustworthy weight or no
  // invoice yet; 'unsettled' when the wallet write failed (billed_at stays NULL → retried).
  async function billShipment(
    order: (typeof orders)[number],
    awb: string,
    settledStatus: 'Delivered' | 'RTO'
  ): Promise<'settled' | 'unsettled' | 'skipped'> {
    const grams = chargeableGrams(order.delhivery_charged_weight_kg, order.delhivery_quoted_weight_kg, false)
    if (grams === 0) {
      console.warn('[delhivery] billing skipped — no trustworthy weight', {
        awb,
        orderId: order.id,
        orderNumber: order.order_number,
      })
      return 'skipped'
    }
    const invoiceCharges = await fetchDelhiveryInvoiceCharges({
      awb,
      settledStatus,
      chargedWeightG: grams,
      originPin,
      destPin: (order as any).dest_pin ?? '',
      paymentType: order.payment_mode === 'cod' ? 'COD' : 'Pre-paid',
      tenantId,
    }).catch(() => null)
    if (!invoiceCharges) return 'skipped'
    const settled =
      invoiceCharges.total > 0
        ? await settleDelhiveryCostToWallet({
            tenantId,
            awb,
            orderRef: order.order_number,
            amountInr: invoiceCharges.total,
            note: `Delhivery ${settledStatus === 'RTO' ? 'RTO' : 'delivery'} invoice — AWB ${awb}`,
          }).catch(() => false)
        : true
    await query(
      `UPDATE orders SET
        delhivery_billed_amount = $2,
        delhivery_freight_charge = $3,
        delhivery_cod_charge = $4,
        delhivery_oda_charge = $5,
        delhivery_billed_at = CASE WHEN $6 THEN NOW() ELSE delhivery_billed_at END,
        delhivery_extra_charge = ROUND(($2 - shipping_amount)::numeric, 2),
        updated_at = NOW()
       WHERE id = $1`,
      [order.id, invoiceCharges.total, invoiceCharges.freight, invoiceCharges.codCharge, invoiceCharges.oda, settled]
    ).catch(() => {})
    return settled ? 'settled' : 'unsettled'
  }

  const BATCH_SIZE = 25
  const results: { orderId: string; awb: string; syncedTo: string }[] = []
  const errors: { awb: string; error: string }[] = []
  const pickedUpAwbs = new Set<string>()

  for (let i = 0; i < orders.length; i += BATCH_SIZE) {
    const batch = orders.slice(i, i + BATCH_SIZE)
    const waybills = batch.map(o => o.awb_number).join(',')

    try {
      const res = await fetch(
        `https://track.delhivery.com/api/v1/packages/json/?waybill=${encodeURIComponent(waybills)}`,
        { headers: { Authorization: `Token ${DELHIVERY_TOKEN}` } }
      )

      if (!res.ok) {
        batch.forEach(o => errors.push({ awb: o.awb_number, error: `HTTP ${res.status}` }))
        continue
      }

      const data = await res.json()
      const shipments: any[] = data?.ShipmentData ?? []

      for (const entry of shipments) {
        const shipment = entry?.Shipment
        if (!shipment) continue

        const awb: string = shipment.AWB
        const order = batch.find(o => o.awb_number === awb)
        if (!order) continue

        const rawType: string = (shipment.Status?.StatusType ?? '').toUpperCase()
        const statusDateTime: string | null = shipment.Status?.StatusDateTime ?? null
        const courierEdd = extractCourierEdd(shipment)

        const rawScans: any[] = shipment.Scans ?? []
        const scans = rawScans.map((s: any) => ({
          activity: s.ScanDetail?.Scan ?? null,
          scanType: s.ScanDetail?.ScanType ?? null,
          instructions: s.ScanDetail?.Instructions ?? null,
          date: s.ScanDetail?.ScanDateTime ?? null,
        }))

        // Resolve stable internal status (shared lib — same logic as admin track route)
        const newShipmentStatus = resolveShipmentStatus(rawType, scans, shipment.Status?.Status ?? null)

        // Derive the STATUS_SYNC key from the RESOLVED status via the shared mapper
        // (single source of truth; keeps cron and the on-demand track route in lockstep).
        const statusType = shipmentStatusToSyncType(newShipmentStatus)
        const syncRule = statusType ? STATUS_SYNC[statusType] : undefined

        // A shipment is "picked up" once it reached at least the picked_up stage.
        if (rankOf(newShipmentStatus) >= rankOf('picked_up')) {
          pickedUpAwbs.add(awb)
        }

        // Always advance shipment_status for every shipment we fetched
        if (isAdvancement(order.shipment_status as any, newShipmentStatus)) {
          await query(`UPDATE orders SET shipment_status = $2, updated_at = NOW() WHERE id = $1`, [
            order.id,
            newShipmentStatus,
          ]).catch(() => {})
        }

        // Courier EDD on every sync until delivered (rules in courier-edd.ts).
        await applyCourierEdd(order.id, courierEdd, newShipmentStatus).catch(err =>
          console.warn('[delhivery] courier EDD update failed', { awb, error: err?.message })
        )

        // Persist charged weight and extra charge when Delhivery returns ChargedWeight.
        const chargedWeightKg: number | null = shipment.ChargedWeight != null ? Number(shipment.ChargedWeight) : null
        if (chargedWeightKg != null && chargedWeightKg !== Number(order.delhivery_charged_weight_kg)) {
          let extraCharge: number | null = null
          if (order.delhivery_quoted_weight_kg != null && order.shipping_amount != null) {
            const quotedKg = Number(order.delhivery_quoted_weight_kg)
            if (chargedWeightKg > quotedKg && quotedKg > 0) {
              extraCharge = Math.round((chargedWeightKg / quotedKg - 1) * Number(order.shipping_amount) * 100) / 100
            }
          }
          await query(
            `UPDATE orders SET delhivery_charged_weight_kg = $2, delhivery_extra_charge = $3, updated_at = NOW() WHERE id = $1`,
            [order.id, chargedWeightKg, extraCharge]
          ).catch(() => {})
        }

        // Settle Delhivery's invoiced charge on a billed terminal state (delivered, or RTO back at
        // origin), once. Runs before the status write so an RTO whose charge can't be settled yet
        // keeps its AWB (status unchanged) and is retried next sync instead of going unbilled.
        const billStatus = statusType === 'DL' ? 'Delivered' : statusType === 'RTO-DL' ? 'RTO' : null
        if (billStatus && !order.delhivery_billed_at) {
          const billed = await billShipment(order, awb, billStatus)
          const rtoAgeDays = statusDateTime ? (Date.now() - new Date(statusDateTime).getTime()) / 86_400_000 : 0
          if (
            billStatus === 'RTO' &&
            billed !== 'settled' &&
            syncRule?.onlyIfCurrent?.includes(order.status) &&
            !(rtoAgeDays > 7)
          ) {
            console.warn('[delhivery] RTO charge not settled yet — deferring RTO-DL', { awb, orderId: order.id })
            continue
          }
        }

        if (!syncRule) continue
        if (syncRule.onlyIfCurrent && !syncRule.onlyIfCurrent.includes(order.status)) continue

        const setClauses: string[] = [`status = '${syncRule.orderStatus}'`, `updated_at = NOW()`]

        if (syncRule.setShippedAt) {
          setClauses.push(
            statusDateTime
              ? `shipped_at = LEAST(COALESCE(shipped_at, $2::timestamptz), $2::timestamptz)`
              : `shipped_at = COALESCE(shipped_at, NOW())`
          )
        }
        if (syncRule.setDeliveredAt) {
          setClauses.push(statusDateTime ? `delivered_at = $2::timestamptz` : `delivered_at = NOW()`)
        }
        if (syncRule.clearAwb) {
          setClauses.push(`awb_number = NULL`)
        }

        const queryParams: any[] = [order.id]
        if ((syncRule.setShippedAt || syncRule.setDeliveredAt) && statusDateTime) {
          queryParams.push(statusDateTime)
        }

        await query(`UPDATE orders SET ${setClauses.join(', ')} WHERE id = $1`, queryParams).catch(() => {})

        // COD orders: flip payment_status to cod_collected on delivery
        if (syncRule.orderStatus === 'delivered' && order.payment_mode === 'cod') {
          await query(
            `UPDATE orders SET payment_status = 'cod_collected', updated_at = NOW() WHERE id = $1 AND payment_status = 'cod_pending'`,
            [order.id]
          ).catch(() => {})
        }
        // A delivered COD order is a sale; a return to origin undoes a prepaid one.
        if (syncRule.orderStatus === 'delivered' || syncRule.orderStatus === 'returned') await queueAdsConversion(order.id, order)

        if (order.customer_email && order.customer_name) {
          sendOrderStatusUpdate(
            order.customer_email,
            order.customer_name,
            order.order_number,
            order.id,
            syncRule.orderStatus,
            order.status
          ).catch(() => {})
        }

        // The customer's own channel (SMS, or WhatsApp with SMS as its fallback) plus the app inbox.
        if (syncRule.orderStatus === 'delivered') notifyOrderDelivered(order.user_id, order.order_number).catch(() => {})
        else if (syncRule.orderStatus === 'out_for_delivery') notifyOutForDelivery(order.user_id, order.order_number).catch(() => {})

        if (syncRule.orderStatus === 'returned') {
          restoreOrderStock(order.id).catch(() => {})
        }

        if (rawType.startsWith('RTO') && order.user_id) {
          createAutoTask({
            userId: order.user_id,
            sourceKind: 'address_rto',
            sourceRefId: order.id,
            title: `Address RTO for #${order.order_number}`,
            description: `Delhivery reported ${rawType}. Decide whether to refund or redispatch and contact the customer.`,
            priority: 'high',
            dueInDays: 1,
          }).catch(() => {})
        }

        results.push({ orderId: order.id, awb, syncedTo: syncRule.orderStatus })
      }
    } catch (err: any) {
      batch.forEach(o => errors.push({ awb: o.awb_number, error: err.message }))
    }
  }

  for (const order of otherOrders) {
    const carrier = getProvider(order.shipping_provider)
    try {
      const t = await carrier.track(order.awb_number, tenantId)
      if (!t) continue
      if (rankOf(t.shipmentStatus as any) >= rankOf('picked_up')) pickedUpAwbs.add(order.awb_number)
      const r = await applyShipmentUpdate(order.id, {
        shipmentStatus: t.shipmentStatus as any,
        statusDateTime: t.statusDateTime,
        courierEdd: t.expectedDelivery,
        courierName: t.courierName,
      })
      if (r.moved && r.orderStatus) results.push({ orderId: order.id, awb: order.awb_number, syncedTo: r.orderStatus })
    } catch (err: any) {
      errors.push({ awb: order.awb_number, error: err?.message || `${carrier.label} tracking failed` })
    }
  }

  // Auto-update pickup request status: if any AWB in a pending request has been
  // picked up (PU/IT/OT/OD/DL or RTO variants), mark the whole request picked_up.
  if (pickedUpAwbs.size > 0) {
    const awbList = Array.from(pickedUpAwbs)
    await query(
      `UPDATE delhivery_pickup_requests
       SET pickup_status = 'picked_up', updated_at = NOW()
       WHERE pickup_status = 'pending'
         AND awbs && $1::text[]`,
      [awbList]
    ).catch(() => {})
  }

  const allRvp = await queryMany<{
    id: string
    shipping_provider?: string | null
    rvp_awb_number: string
    order_id: string
    user_id: string | null
    order_number: string
  }>(
    `SELECT rr.id, rr.rvp_awb_number, rr.order_id, o.shipping_provider,
            o.user_id, o.order_number
     FROM return_requests rr
     LEFT JOIN orders o ON o.id = rr.order_id
     WHERE rr.rvp_awb_number IS NOT NULL
       AND rr.status = 'approved'
       AND rr.received_at IS NULL`,
    []
  ).catch(
    () => [] as { id: string; shipping_provider?: string | null; rvp_awb_number: string; order_id: string; user_id: string | null; order_number: string }[]
  )
  const rvpRequests = allRvp.filter(r => !isOther(r))
  const otherRvp = allRvp.filter(isOther)

  const rvpResults: { returnRequestId: string; awb: string; receivedAt: boolean }[] = []
  const rvpErrors: { awb: string; error: string }[] = []

  for (let i = 0; i < rvpRequests.length; i += BATCH_SIZE) {
    const batch = rvpRequests.slice(i, i + BATCH_SIZE)
    const waybills = batch.map(r => r.rvp_awb_number).join(',')

    try {
      const res = await fetch(
        `https://track.delhivery.com/api/v1/packages/json/?waybill=${encodeURIComponent(waybills)}`,
        { headers: { Authorization: `Token ${DELHIVERY_TOKEN}` } }
      )

      if (!res.ok) {
        batch.forEach(r => rvpErrors.push({ awb: r.rvp_awb_number, error: `HTTP ${res.status}` }))
        continue
      }

      const data = await res.json()
      const shipments: any[] = data?.ShipmentData ?? []

      for (const entry of shipments) {
        const shipment = entry?.Shipment
        if (!shipment) continue

        const awb: string = shipment.AWB
        const rr = batch.find(r => r.rvp_awb_number === awb)
        if (!rr) continue

        const statusLabel: string = (shipment.Status?.Status ?? '').toLowerCase()
        const statusDateTime: string | null = shipment.Status?.StatusDateTime ?? null
        const destReceiveDate: string | null = shipment.DestRecieveDate ?? null
        const returnedDate: string | null = shipment.ReturnedDate ?? null

        const isReceivedAtWarehouse = destReceiveDate !== null || returnedDate !== null || statusLabel === 'delivered'

        if (!isReceivedAtWarehouse) continue

        const receivedAt = destReceiveDate ?? returnedDate ?? statusDateTime ?? new Date().toISOString()

        await query(`UPDATE return_requests SET received_at = $2, updated_at = NOW() WHERE id = $1`, [
          rr.id,
          receivedAt,
        ]).catch(() => {})

        if (rr.user_id) {
          completeAutoTask('schedule_pickup', rr.order_id).catch(() => {})
          createAutoTask({
            userId: rr.user_id,
            sourceKind: 'inspect_refund',
            sourceRefId: rr.order_id,
            title: `Inspect returned item & process refund for #${rr.order_number}`,
            description: 'RVP package received at warehouse. Inspect condition and issue refund.',
            priority: 'high',
            dueInDays: 2,
          }).catch(() => {})
        }

        rvpResults.push({ returnRequestId: rr.id, awb, receivedAt: true })
      }
    } catch (err: any) {
      batch.forEach(r => rvpErrors.push({ awb: r.rvp_awb_number, error: err.message }))
    }
  }

  for (const rr of otherRvp) {
    const carrier = getProvider(rr.shipping_provider)
    try {
      const t = await carrier.trackReverse(rr.rvp_awb_number, tenantId)
      if (!t || (t.shipmentStatus !== 'delivered' && t.shipmentStatus !== 'rto_delivered')) continue
      await query(`UPDATE return_requests SET received_at = $2, updated_at = NOW() WHERE id = $1`, [rr.id, t.statusDateTime || new Date().toISOString()]).catch(() => {})
      if (rr.user_id) {
        completeAutoTask('schedule_pickup', rr.order_id).catch(() => {})
        createAutoTask({
          userId: rr.user_id,
          sourceKind: 'inspect_refund',
          sourceRefId: rr.order_id,
          title: `Inspect returned item & process refund for #${rr.order_number}`,
          description: 'RVP package received at warehouse. Inspect condition and issue refund.',
          priority: 'high',
          dueInDays: 2,
        }).catch(() => {})
      }
      rvpResults.push({ returnRequestId: rr.id, awb: rr.rvp_awb_number, receivedAt: true })
    } catch (err: any) {
      rvpErrors.push({ awb: rr.rvp_awb_number, error: err?.message || `${carrier.label} tracking failed` })
    }
  }

  return NextResponse.json({
    total: allOrders.length,
    synced: results.length,
    results,
    errors: errors.length > 0 ? errors : undefined,
    rvp: {
      total: allRvp.length,
      received: rvpResults.length,
      results: rvpResults,
      errors: rvpErrors.length > 0 ? rvpErrors : undefined,
    },
  })
}

// Status moves this sync makes show as the courier's on each order's change log.
export const POST = (request: NextRequest) => runWithAuditActor('delhivery', () => handle(request))
