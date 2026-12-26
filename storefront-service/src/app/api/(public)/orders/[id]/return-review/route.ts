import { NextRequest, NextResponse } from 'next/server'
import { orderAddressSql } from '@jeffi/gst'
import { queryOne, query, queryMany, withTransaction, resolveRequestTenant } from '@/lib/shared/db'
import { requireAdminScope } from '@/lib/auth/jwt'
import { sendReturnStatusEmail, sendPaymentStatusUpdate } from '@/lib/email'
import { deductOrderStock, InsufficientStockError } from '@/lib/orders/inventory-deduct'
import { getRazorpayForPayment, isRazorpayEnabled } from '@/lib/payments/razorpay'
import { applyRouteRefund } from '@/lib/payments/route-settlement'
import { restoreOrderStock } from '@/lib/orders/order-stock'
import { createAutoTask, completeAutoTask } from '@/lib/shared/auto-tasks'
import { logActivity } from '@/lib/shared/activity'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { revokeOrderEntitlements } from '@/lib/orders/entitlements'
import { REFUND_BUSY, claimRefund, refundCapacity, releaseRefund, returnRefundSums } from '@/lib/payments/refund'
import { UNPAID_PART, everythingBack, isPaid, payingStatus } from '@/lib/orders/unpaid'
import { recordRefund } from '@/lib/payments/refund-records'
import { queueAdsConversion } from '@/lib/google-ads/conversions/queue'
import { marketplaceRefusalFor } from '@/lib/marketplace/order-guard'
import { signedAmount } from '@/components/visitor/prices'
import { getStoreRegion } from '@/lib/region/store-region-server'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await requireAdminScope(request, 'orders:write')
    if (admin instanceof NextResponse) return admin

    const orderId = id
    const mpRefusal = await marketplaceRefusalFor(orderId, 'review')
    if (mpRefusal) return NextResponse.json({ error: mpRefusal }, { status: 409 })
    const body = await request.json()
    const { action, adminNotes, returnTrackingNumber, restock, replacementVariants } = body
    // replacementVariants: optional map { [order_item_id]: { variant_id, sub_variant_id } }
    // the admin picks when the original variant/sub-variant of a replacement item no
    // longer exists (removed/deactivated by a later product edit). Used only for
    // action === 'process' on a replacement.
    const rvMap: Record<string, { variant_id: string | null; sub_variant_id: string | null }> =
      replacementVariants && typeof replacementVariants === 'object' ? replacementVariants : {}

    const VALID_ACTIONS = ['approve', 'reject', 'mark_received', 'process']
    if (!action || !VALID_ACTIONS.includes(action)) {
      return NextResponse.json({ error: 'Invalid action.' }, { status: 400 })
    }

    if (action === 'reject' && (!adminNotes || !adminNotes.trim())) {
      return NextResponse.json({ error: 'Admin notes are required when rejecting a return.' }, { status: 400 })
    }

    const order = await queryOne(
      `
      SELECT o.id, o.order_number, o.status, o.payment_status, o.total_amount, o.currency,
        o.customer_name, o.customer_email, o.user_id, o.original_order_id, o.gclid, o.gbraid, o.wbraid,
        json_build_object('email', u.email, 'first_name', u.first_name, 'last_name', u.last_name) AS users
      FROM orders o
      LEFT JOIN users u ON o.user_id = u.id
      WHERE o.id = $1
    `,
      [orderId]
    )

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    }

    const returnRequest = await queryOne(
      `SELECT * FROM return_requests WHERE order_id = $1 AND status NOT IN ('rejected', 'completed') ORDER BY created_at DESC LIMIT 1`,
      [orderId]
    )

    if (!returnRequest) {
      return NextResponse.json({ error: 'No active return request found for this order.' }, { status: 404 })
    }

    const user = order.users
    const userEmail = user?.email || order.customer_email
    const userName = user ? `${user.first_name || ''} ${user.last_name || ''}`.trim() : order.customer_name

    if (action === 'approve') {
      if (order.status !== 'return_requested') {
        return NextResponse.json({ error: `Cannot approve — order status is "${order.status}"` }, { status: 400 })
      }

      await withTransaction(async client => {
        await client.query(
          `UPDATE return_requests SET status = 'approved', admin_notes = $1, reviewed_by = $2, reviewed_at = NOW(), updated_at = NOW() WHERE id = $3`,
          [adminNotes?.trim() || null, admin.adminId, returnRequest.id]
        )
        await client.query(`UPDATE orders SET status = 'return_approved', updated_at = NOW() WHERE id = $1`, [orderId])
      })

      if (userEmail && userName) {
        sendReturnStatusEmail(userEmail, userName, order.order_number, orderId, 'approved', {
          returnType: returnRequest.type,
        }).catch(() => {})
      }

      completeAutoTask('review_return', orderId, { actorAdminId: admin.adminId }).catch(() => {})
      if (order.user_id) {
        // Abroad no courier picks up: staff agree the way back with the shopper.
        const { isIndia } = await getStoreRegion()
        createAutoTask({
          userId: order.user_id,
          sourceKind: 'schedule_pickup',
          sourceRefId: orderId,
          title: isIndia ? `Schedule return pickup for #${order.order_number}` : `Arrange the return for #${order.order_number}`,
          priority: 'high',
          dueInDays: 1,
        }).catch(() => {})

        logActivity({
          userId: order.user_id,
          actorId: admin.adminId,
          kind: 'return_status',
          referenceId: orderId,
          referenceType: 'orders',
          summary: `${returnRequest.type === 'replacement' ? 'Replacement' : 'Return'} approved for #${order.order_number}`,
          metadata: { return_type: returnRequest.type, status: 'return_approved' },
        }).catch(() => {})
      }

      return NextResponse.json({ success: true, newStatus: 'return_approved' })
    }

    if (action === 'reject') {
      if (order.status !== 'return_requested') {
        return NextResponse.json({ error: `Cannot reject — order status is "${order.status}"` }, { status: 400 })
      }

      await withTransaction(async client => {
        await client.query(
          `UPDATE return_requests SET status = 'rejected', admin_notes = $1, reviewed_by = $2, reviewed_at = NOW(), resolved_at = NOW(), updated_at = NOW() WHERE id = $3`,
          [adminNotes.trim(), admin.adminId, returnRequest.id]
        )
        await client.query(`UPDATE orders SET status = 'return_rejected', updated_at = NOW() WHERE id = $1`, [orderId])
      })

      if (userEmail && userName) {
        sendReturnStatusEmail(userEmail, userName, order.order_number, orderId, 'rejected', {
          adminNotes: adminNotes.trim(),
        }).catch(() => {})
      }

      completeAutoTask('review_return', orderId, { actorAdminId: admin.adminId }).catch(() => {})

      if (order.user_id) {
        logActivity({
          userId: order.user_id,
          actorId: admin.adminId,
          kind: 'return_status',
          referenceId: orderId,
          referenceType: 'orders',
          summary: `${returnRequest.type === 'replacement' ? 'Replacement' : 'Return'} rejected for #${order.order_number}: ${adminNotes.trim()}`,
          metadata: { return_type: returnRequest.type, status: 'return_rejected', notes: adminNotes.trim() },
        }).catch(() => {})
      }

      return NextResponse.json({ success: true, newStatus: 'return_rejected' })
    }

    if (action === 'mark_received') {
      if (order.status !== 'return_approved') {
        return NextResponse.json({ error: `Cannot mark received — order status is "${order.status}"` }, { status: 400 })
      }

      await withTransaction(async client => {
        await client.query(
          `UPDATE return_requests SET status = 'received', return_tracking_number = $1, reviewed_by = $2, reviewed_at = NOW(), received_at = NOW(), updated_at = NOW() WHERE id = $3`,
          [returnTrackingNumber?.trim() || null, admin.adminId, returnRequest.id]
        )
        await client.query(`UPDATE orders SET status = 'return_received', updated_at = NOW() WHERE id = $1`, [orderId])
      })

      if (userEmail && userName) {
        sendReturnStatusEmail(userEmail, userName, order.order_number, orderId, 'received', {
          returnType: returnRequest.type,
        }).catch(() => {})
      }

      completeAutoTask('schedule_pickup', orderId, { actorAdminId: admin.adminId }).catch(() => {})
      if (order.user_id) {
        createAutoTask({
          userId: order.user_id,
          sourceKind: 'inspect_refund',
          sourceRefId: orderId,
          title: `Inspect returned item & process refund for #${order.order_number}`,
          priority: 'high',
          dueInDays: 2,
        }).catch(() => {})

        logActivity({
          userId: order.user_id,
          actorId: admin.adminId,
          kind: 'return_status',
          referenceId: orderId,
          referenceType: 'orders',
          summary: `Return parcel received for #${order.order_number}`,
          metadata: {
            return_type: returnRequest.type,
            status: 'return_received',
            tracking: returnTrackingNumber || null,
          },
        }).catch(() => {})
      }

      return NextResponse.json({ success: true, newStatus: 'return_received' })
    }

    if (action === 'process') {
      if (order.status !== 'return_received') {
        return NextResponse.json({ error: `Cannot process — order status is "${order.status}"` }, { status: 400 })
      }

      // Fetch the specific items being returned, in the units they were sold in (a return keeps only the quantity)
      const returnItems: any[] = await queryMany(
        `SELECT rri.*, oi.sub_variant_id, oi.is_digital, oi.buy_mode, oi.buy_unit, oi.sold_unit, oi.sold_unit_factor,
                oi.base_quantity * rri.quantity / NULLIF(oi.quantity, 0) AS base_quantity
         FROM return_request_items rri
         JOIN order_items oi ON oi.id = rri.order_item_id
         WHERE rri.return_request_id = $1`,
        [returnRequest.id]
      )

      // Fall back to all order items if no item-level records (legacy requests)
      const useItemLevel = returnItems.length > 0

      // A request stored before its discount counted can ask for more than the order cost.
      const cost = parseFloat(order.total_amount)
      // Only a refund keeps the return charge back (never more than was returnable); after a withdrawal from the whole
      // order everything paid goes back, the delivery included.
      const sums = returnRequest.type === 'refund' ? await returnRefundSums(order, useItemLevel ? returnItems : null, returnRequest) : null
      const refundAmount =
        sums?.gross ??
        (useItemLevel ? Math.min(returnItems.reduce((sum: number, i: any) => sum + parseFloat(i.refund_amount), 0), Number.isFinite(cost) ? cost : Infinity) : cost)
      const appliedCharge = sums?.charge ?? 0
      const netRefundAmount = sums?.net ?? Math.max(0, Math.round(refundAmount * 100) / 100)
      const chargeBreakdown = { grossRefund: refundAmount, charge: appliedCharge, netRefund: netRefundAmount }

      // A replacement's money sits on the order it replaced.
      const paymentOrderId = order.original_order_id || orderId
      const effectivePaymentStatus = await payingStatus(order)
      // Only what came back goes on sale again, in the units it was sold in; a legacy whole-order request puts all of it back.
      const backLines = useItemLevel ? returnItems.map((i: any) => ({ orderItemId: String(i.order_item_id), quantity: Number(i.quantity) })) : undefined
      const putBack = async (): Promise<string[]> => {
        if (restock === false) return []
        const r = await restoreOrderStock(orderId, undefined, backLines).catch(() => ({ skipped: [] as any[] }))
        return (r?.skipped || []).map((s: any) => s.reason)
      }

      if (returnRequest.type === 'refund') {
        // Not paid: a return of all of it closes with nothing owed; a part of it waits until the order is paid.
        const unpaid = !isPaid(effectivePaymentStatus)
        if (unpaid && useItemLevel && !(await everythingBack(orderId, returnRequest.id))) {
          return NextResponse.json({ error: UNPAID_PART, code: 'unpaid_part', amount: netRefundAmount }, { status: 409 })
        }
        let refundFailed = false

        // When the return standard charge covers the whole returnable amount, netRefundAmount is
        // 0: no money goes back, so skip the Razorpay call entirely and fall through to the
        // manual completion below (which leaves payment_status untouched — nothing was refunded).
        if (netRefundAmount > 0 && effectivePaymentStatus === 'paid' && (await isRazorpayEnabled())) {
          // Claimed before the first gateway call, so a second click never refunds twice; let go at the end.
          const now = await claimRefund(paymentOrderId, orderId)
          if (!now) return NextResponse.json({ error: REFUND_BUSY, code: 'refund_busy' }, { status: 409 })
          try {
            if (now.status !== 'return_received') {
              return NextResponse.json({ error: 'This return was processed meanwhile. Reload the page to see it.', code: 'already_processed' }, { status: 409 })
            }
            // Refund EVERY completed Razorpay payment on the order — the initial charge AND any
            // later top-ups (e.g. a variant-change collection) — spreading netRefundAmount across
            // them. A single LIMIT 1 refund under-refunds the buyer whenever the return spans more
            // than one payment. Mirrors the direct-refund route.
            const paymentRecords = await queryMany<any>(
              `SELECT id, transaction_id, amount, gateway_response, gateway_account FROM payments
               WHERE order_id = $1 AND payment_gateway = 'razorpay' AND status = 'completed'
               ORDER BY created_at DESC`,
              [paymentOrderId]
            )
            const refundable = (paymentRecords || []).filter((p: any) => p.transaction_id)

            if (refundable.length > 0) {
              // Each payment refunds on the account that collected it (getRazorpayForPayment). applyRouteRefund
              // decides own-vs-platform ledger effects itself and claws back the tenant's share proportionally.
              const tenant = await resolveRequestTenant()

              // Cap the spread at what was actually captured, so we never ask Razorpay to refund
              // more than a payment holds. What it can't give back stays owed.
              const capturedTotal = refundable.reduce((s: number, p: any) => s + refundCapacity(p), 0)
              let remaining = Math.min(netRefundAmount, capturedTotal)
              let refunded = 0
              let stopped: string | null = null

              for (const paymentRecord of refundable) {
                if (remaining <= 0) break
                const captured = refundCapacity(paymentRecord)
                const thisRefund = Math.min(captured, remaining)
                if (!(thisRefund > 0)) continue
                const amountInPaise = Math.round(thisRefund * 100)
                let refund: any
                try {
                  const razorpay = await getRazorpayForPayment({ tenantId: tenant?.tenantId, paymentId: paymentRecord.transaction_id, account: paymentRecord.gateway_account })
                  refund = await razorpay.payments.refund(paymentRecord.transaction_id, {
                    amount: amountInPaise,
                  })
                } catch (e: any) {
                  // Refused before anything went back: the refund failed. After: what went back stands and the rest is owed.
                  if (refunded > 0) stopped = e?.error?.description || e?.message || 'The payment gateway refused the refund.'
                  else refundFailed = true
                  break
                }
                recordRefund({ refund, paymentRowId: paymentRecord.id, orderId: paymentOrderId, purpose: 'return' }).catch(() => {})

                // Claw back the tenant's share of this PARTIAL return. Without this the buyer was
                // refunded from platform funds while the tenant kept 100% of their share.
                const outcome = await applyRouteRefund({
                  tenantId: tenant?.tenantId,
                  paymentId: paymentRecord.transaction_id,
                  refundId: refund.id,
                  refundPaise: amountInPaise,
                  orderRef: order.order_number,
                })
                if (outcome.unrecoveredPaise > 0) {
                  console.error(
                    `[return-review] transfer reversal INCOMPLETE order=${orderId} payment=${paymentRecord.transaction_id} ` +
                      `unrecoveredPaise=${outcome.unrecoveredPaise}`
                  )
                }
                // Booked as soon as it went back, so a refusal on a later payment loses none of it.
                await query(`UPDATE payments SET status = 'refunded', gateway_response = $1, updated_at = NOW() WHERE id = $2`, [
                  JSON.stringify({
                    ...(typeof paymentRecord.gateway_response === 'string'
                      ? JSON.parse(paymentRecord.gateway_response)
                      : paymentRecord.gateway_response || {}),
                    refund,
                  }),
                  paymentRecord.id,
                ])
                refunded = Math.round((refunded + thisRefund) * 100) / 100
                remaining = Math.round((remaining - thisRefund) * 100) / 100
              }

              if (!refundFailed) {
                // Something still owed keeps the order paid, so the rest can be refunded or recorded on it.
                const stillOwed = Math.max(0, Math.round((netRefundAmount - refunded) * 100) / 100)
                const settled = stillOwed <= 0.01
                await withTransaction(async client => {
                  await client.query(
                    `UPDATE orders SET status = 'returned'${settled ? ", payment_status = 'refunded'" : ''}, updated_at = NOW() WHERE id = $1`,
                    [orderId]
                  )
                  if (settled && order.original_order_id) {
                    await client.query(
                      `UPDATE orders SET payment_status = 'refunded', updated_at = NOW() WHERE id = $1`,
                      [order.original_order_id]
                    )
                  }
                  await client.query(
                    `UPDATE return_requests SET status = 'completed', reviewed_by = $1, reviewed_at = NOW(), resolved_at = NOW(), updated_at = NOW() WHERE id = $2`,
                    [admin.adminId, returnRequest.id]
                  )
                  // Digital lines are not returnable, but a legacy whole-order refund (or a digital line
                  // that slipped in) must still lose vault access.
                  const digitalIds = returnItems.filter((i: any) => i.is_digital).map((i: any) => i.order_item_id)
                  if (!useItemLevel || digitalIds.length > 0) {
                    await revokeOrderEntitlements(client, {
                      orderId,
                      orderItemIds: useItemLevel ? digitalIds : undefined,
                      reason: 'refund',
                    })
                  }
                })
                await queueAdsConversion(orderId, order)

                const stockWarnings = await putBack()

                // The mail names what went back, never what is still to come.
                if (userEmail && userName) {
                  sendPaymentStatusUpdate(
                    userEmail,
                    userName,
                    order.order_number,
                    orderId,
                    'refunded',
                    refunded
                  ).catch(() => {})
                }

                completeAutoTask('inspect_refund', orderId, { actorAdminId: admin.adminId }).catch(() => {})

                if (order.user_id) {
                  logActivity({
                    userId: order.user_id,
                    actorId: admin.adminId,
                    kind: 'return_status',
                    referenceId: orderId,
                    referenceType: 'orders',
                    summary: `Refund of ${signedAmount(refundAmount, order.currency)} processed for #${order.order_number}${settled ? '' : `, ${signedAmount(stillOwed, order.currency)} still owed`}`,
                    metadata: { return_type: 'refund', status: 'returned', amount: refundAmount, ...(settled ? {} : { refunded, stillOwed }) },
                  }).catch(() => {})
                }

                return NextResponse.json({
                  success: true,
                  newStatus: 'returned',
                  refundFailed: false,
                  refundedAmount: refunded,
                  stillOwed: settled ? 0 : stillOwed,
                  ...(stopped ? { refundNote: stopped } : {}),
                  stockWarnings,
                  ...chargeBreakdown,
                })
              }
            }
          } finally {
            await releaseRefund(paymentOrderId)
          }
        }

        await withTransaction(async client => {
          await client.query(`UPDATE orders SET status = 'returned', updated_at = NOW() WHERE id = $1`, [orderId])
          await client.query(
            `UPDATE return_requests SET status = 'completed', reviewed_by = $1, reviewed_at = NOW(), resolved_at = NOW(), updated_at = NOW() WHERE id = $2`,
            [admin.adminId, returnRequest.id]
          )
          // Refund fully absorbed by the return charge: record WHY on the completed payment so
          // both the admin panel and the customer page can explain the zero refund. payment_status
          // is deliberately left as 'paid' — no money went back.
          if (netRefundAmount <= 0 && effectivePaymentStatus === 'paid') {
            await client.query(
              `UPDATE payments SET gateway_response = COALESCE(gateway_response, '{}'::jsonb) || $1::jsonb, updated_at = NOW()
               WHERE order_id = $2 AND payment_gateway = 'razorpay' AND status = 'completed'`,
              [JSON.stringify({ returnCharge: chargeBreakdown }), paymentOrderId]
            )
          }
        })
        await queueAdsConversion(orderId, order)

        const stockWarnings = await putBack()

        if (unpaid && userEmail && userName) sendReturnStatusEmail(userEmail, userName, order.order_number, orderId, 'closed_unpaid').catch(() => {})

        completeAutoTask('inspect_refund', orderId, { actorAdminId: admin.adminId }).catch(() => {})

        if (order.user_id) {
          logActivity({
            userId: order.user_id,
            actorId: admin.adminId,
            kind: 'return_status',
            referenceId: orderId,
            referenceType: 'orders',
            summary: refundFailed
              ? `Refund failed for #${order.order_number} — manual intervention needed`
              : `Return marked complete for #${order.order_number}`,
            metadata: { return_type: 'refund', status: 'returned', refundFailed },
          }).catch(() => {})
        }

        return NextResponse.json({
          success: true,
          newStatus: 'returned',
          refundFailed,
          // No gateway refund here: the money went back only if the store had already recorded it.
          refunded: effectivePaymentStatus === 'refunded',
          // Nothing was paid for the order, so nothing is owed for what came back.
          ...(unpaid ? { nothingPaid: true } : {}),
          stockWarnings,
          ...chargeBreakdown,
        })
      }

      if (returnRequest.type === 'replacement') {
        // Items for replacement: only the returned items (item-level), else all order items
        const replacementItems: any[] = useItemLevel
          ? returnItems
          : await queryMany('SELECT * FROM order_items WHERE order_id = $1', [orderId])

        const replacementTotal = useItemLevel ? refundAmount : parseFloat(order.total_amount)
        // Not paid: the order goes back to delivered with its bill standing, and the goods go out again for nothing.
        const unpaid = !isPaid(effectivePaymentStatus)
        const paidFor = unpaid ? 0 : replacementTotal

        // Resolve the effective grain to ship for each replacement item. If the
        // original variant/sub-variant is gone/inactive, the admin must supply an
        // override via replacementVariants (keyed by order_item_id); we validate the
        // override resolves to an ACTIVE grain of the SAME product. Missing overrides
        // for gone grains → 409 with the list, so the UI can prompt a variant picker.
        const isActiveVariant = async (vid: string | null): Promise<boolean> => {
          if (!vid) return true
          const r = await queryOne<{ is_active: boolean }>(`SELECT is_active FROM product_variants WHERE id = $1`, [
            vid,
          ])
          return !!r && r.is_active !== false
        }
        const isActiveSubVariant = async (svid: string | null): Promise<boolean> => {
          if (!svid) return true
          const r = await queryOne<{ is_active: boolean }>(`SELECT is_active FROM product_sub_variants WHERE id = $1`, [
            svid,
          ])
          return !!r && r.is_active !== false
        }

        const needsPick: {
          order_item_id: string
          product_id: string
          product_name: string
          variant_name: string | null
          options: any[]
        }[] = []
        const resolvedItems: any[] = []
        for (const item of replacementItems) {
          const oiId = item.order_item_id || item.id // return_request_items use order_item_id; legacy order_items use id
          const override = rvMap[oiId]
          let variantId: string | null = item.variant_id || null
          let subVariantId: string | null = item.sub_variant_id || null
          let variantName: string | null = item.variant_name || null

          if (override && (override.variant_id || override.sub_variant_id)) {
            // Admin-picked grain — validate it belongs to this product and is active,
            // and adopt its CURRENT name so the replacement line shows the chosen
            // variant (not the original, now-deleted one).
            variantId = override.variant_id || null
            subVariantId = override.sub_variant_id || null
            const chosen = await queryOne<{ ok: boolean; vname: string | null; svname: string | null }>(
              `SELECT (($2::uuid IS NULL OR pv.id IS NOT NULL) AND ($3::uuid IS NULL OR psv.id IS NOT NULL)) AS ok,
                      pv.variant_name AS vname, psv.sub_variant_name AS svname
                 FROM (SELECT 1) x
                 LEFT JOIN product_variants pv ON pv.id = $2::uuid AND pv.product_id = $1 AND pv.is_active = true
                 LEFT JOIN product_sub_variants psv ON psv.id = $3::uuid AND psv.product_id = $1 AND psv.is_active = true`,
              [item.product_id, variantId, subVariantId]
            )
            if (!chosen?.ok) {
              return NextResponse.json(
                { error: 'Selected replacement variant is invalid or inactive.' },
                { status: 400 }
              )
            }
            variantName = chosen.svname || chosen.vname || variantName
          } else if (
            !(await isActiveVariant(item.variant_id || null)) ||
            !(await isActiveSubVariant(item.sub_variant_id || null))
          ) {
            // Original grain gone/inactive and no override supplied → ask the admin.
            // Attach the product's active grains so the UI can render a picker inline.
            const opts = await queryMany<{
              variant_id: string
              sub_variant_id: string | null
              label: string
              sku: string | null
              stock_status: string | null
            }>(
              `SELECT pv.id AS variant_id, NULL::uuid AS sub_variant_id,
                      pv.variant_name AS label, pv.sku, pv.stock_status
                 FROM product_variants pv
                WHERE pv.product_id = $1 AND pv.is_active = true
                  AND NOT EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = true)
               UNION ALL
               SELECT pv.id AS variant_id, sv.id AS sub_variant_id,
                      pv.variant_name || ' / ' || sv.sub_variant_name AS label, sv.sku, sv.stock_status
                 FROM product_sub_variants sv
                 JOIN product_variants pv ON pv.id = sv.variant_id
                WHERE sv.product_id = $1 AND sv.is_active = true AND pv.is_active = true
               ORDER BY label`,
              [item.product_id]
            )
            needsPick.push({
              order_item_id: oiId,
              product_id: item.product_id,
              product_name: item.product_name,
              variant_name: item.variant_name || null,
              options: opts,
            })
            continue
          }
          resolvedItems.push({ ...item, _variantId: variantId, _subVariantId: subVariantId, _variantName: variantName })
        }

        if (needsPick.length > 0) {
          return NextResponse.json({ error: 'variant_pick_required', needsVariantPick: needsPick }, { status: 409 })
        }

        let newOrderId: string
        let newOrderNumber: string
        const { inventoryValidationEnabled } = await getFeatureFlags()
        // The lines at their price less what their discounts took, so a later return of one gives back what was paid for it.
        const linesTotal = Math.round(resolvedItems.reduce((sum: number, it: any) => sum + parseFloat((parseFloat(it.quantity) * parseFloat(it.unit_price)).toFixed(2)), 0) * 100) / 100
        const replacementDiscount = Math.max(0, Math.round((linesTotal - paidFor) * 100) / 100)

        await withTransaction(async client => {
          const newOrderResult = await client.query(
            `INSERT INTO orders (
              user_id, order_number, status, payment_status, subtotal, tax_amount,
              shipping_amount, discount_amount, total_amount,
              shipping_address_id, shipping_address_snapshot, billing_address_id, billing_address_snapshot,
              customer_name, customer_email, notes, original_order_id, currency
            )
            SELECT user_id,
              'RPL-' || order_number,
              'confirmed',
              'paid',
              $2, 0, 0, $3, $4,
              shipping_address_id, ${orderAddressSql('orders')},
              billing_address_id, ${orderAddressSql('orders', 'billing')},
              customer_name, customer_email,
              'Replacement for order #' || order_number,
              id, currency
            FROM orders WHERE id = $1
            RETURNING id, order_number`,
            [orderId, replacementDiscount > 0 ? linesTotal : paidFor, replacementDiscount, paidFor]
          )

          const newOrder = newOrderResult.rows[0]
          newOrderId = newOrder.id
          newOrderNumber = newOrder.order_number

          for (const item of resolvedItems) {
            const qty = parseFloat(item.quantity)
            const unitPrice = parseFloat(item.unit_price)
            const variantId: string | null = item._variantId
            const subVariantId: string | null = item._subVariantId
            const variantName: string | null = item._variantName ?? item.variant_name ?? null
            await client.query(
              `INSERT INTO order_items (order_id, product_id, variant_id, sub_variant_id, product_name, variant_name, quantity, unit_price, total_price, buy_mode, buy_unit, sold_unit, sold_unit_factor, base_quantity, is_digital)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
              [
                newOrderId,
                item.product_id,
                variantId,
                subVariantId,
                item.product_name,
                variantName,
                qty,
                unitPrice,
                parseFloat((qty * unitPrice).toFixed(2)),
                item.buy_mode || 'unit',
                item.buy_unit || null,
                item.sold_unit || null,
                item.sold_unit_factor ?? null,
                item.base_quantity ?? null,
                !!item.is_digital,
              ]
            )
          }

          // Short stock refuses the replacement. The returned units go back on sale only after this, so none of them is sent out.
          if (inventoryValidationEnabled) await deductOrderStock(newOrderId, {}, client)

          await client.query(
            `UPDATE return_requests SET status = 'completed', replacement_order_id = $1, reviewed_by = $2, reviewed_at = NOW(), resolved_at = NOW(), updated_at = NOW() WHERE id = $3`,
            [newOrderId, admin.adminId, returnRequest.id]
          )

          await client.query(`UPDATE orders SET status = $2, updated_at = NOW() WHERE id = $1`, [orderId, unpaid ? 'delivered' : 'returned'])
        })

        if (restock !== false) restoreOrderStock(orderId, undefined, backLines).catch(() => {})

        if (userEmail && userName) {
          sendReturnStatusEmail(userEmail, userName, order.order_number, orderId, 'replacement_created', {
            replacementOrderNumber: newOrderNumber!,
            replacementOrderId: newOrderId!,
          }).catch(() => {})
        }

        completeAutoTask('inspect_refund', orderId, { actorAdminId: admin.adminId }).catch(() => {})

        if (order.user_id) {
          logActivity({
            userId: order.user_id,
            actorId: admin.adminId,
            kind: 'return_status',
            referenceId: orderId,
            referenceType: 'orders',
            summary: `Replacement order #${newOrderNumber!} created for return on #${order.order_number}`,
            metadata: {
              return_type: 'replacement',
              status: unpaid ? 'delivered' : 'returned',
              replacement_order_id: newOrderId!,
              replacement_order_number: newOrderNumber!,
            },
          }).catch(() => {})
        }

        return NextResponse.json({
          success: true,
          newStatus: unpaid ? 'delivered' : 'returned',
          replacementOrderId: newOrderId!,
          replacementOrderNumber: newOrderNumber!,
        })
      }
    }

    return NextResponse.json({ error: 'Unhandled action' }, { status: 400 })
  } catch (err: any) {
    if (err instanceof InsufficientStockError) return NextResponse.json({ error: err.message, code: err.code }, { status: 409 })
    return NextResponse.json({ error: err?.message || 'Failed to process return review' }, { status: 500 })
  }
}
