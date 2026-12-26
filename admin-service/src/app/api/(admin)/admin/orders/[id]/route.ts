import { NextRequest, NextResponse } from 'next/server'
import { isPortCode, orderAddressSql } from '@jeffi/gst'
import { queueAdsConversion } from '@/lib/google-ads/conversions/queue'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, queryMany } from '@/lib/shared/db'
import { z } from 'zod'
import { parseBody, zNonEmpty } from '@/lib/shared/validate'
import { sendAuditedMail } from '@/lib/shared/mail-audit'
import { restoreOrderStock } from '@/lib/orders/order-stock'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { storeContactLine, currentBrandNameAsync, customerMailFromAsync } from '@/lib/catalog/brand'
import { orderUrlById } from '@/lib/shared/customer-links'
import { mailShell } from '@/lib/shared/mail-template'
import { isFulfilledStatus } from '@/lib/orders/fulfilled-status'
import { marketplaceRefusalFor } from '@/lib/marketplace/order-guard'
import { buyerContactSql } from '@/lib/marketplace/buyer-contact'
import { mailFor } from '@/lib/email/recipient'
import { adminApi } from '@/lib/i18n/api-text'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { MANUAL_PROVIDER_ID } from '@/lib/shipping/providers/manual'
import { localizeForStaff, STAFF_PRODUCT_LINE } from '@/lib/i18n/content/staff'

export const dynamic = 'force-dynamic'

const patchSchema = z
  .object({
    status: zNonEmpty.optional(),
    awb_number: z.string().optional(),
    notes: z.string().optional(),
    estimated_delivery_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD')
      .optional(),
    // COD remittance: true = mark cash received from Delhivery now, false = clear it.
    cod_remitted: z.boolean().optional(),
    // An export's shipping bill, known once customs has the parcel; '' clears a part.
    export_shipping_bill_no: z.string().trim().max(20).optional(),
    export_shipping_bill_date: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Must be YYYY-MM-DD').optional(),
    export_port_code: z.string().trim().toUpperCase().refine(c => !c || isPortCode(c), 'Must be the six characters of a port code').optional(),
  })
  .refine(d => Object.values(d).some(v => v !== undefined), {
    message: 'At least one field is required',
  })

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'orders:read'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const order = await queryOne<any>(
      `
      SELECT o.*,
        ${orderAddressSql('o')} AS shipping_address,
        (SELECT json_build_object('id', a.id, 'invoice_number', a.invoice_number, 'invoice_date', a.invoice_date) FROM orders a WHERE a.id = o.draft_of_id) AS amends
      FROM orders o
      WHERE o.id = $1
    `,
      [id]
    )

    if (!order) return NextResponse.json({ error: await adminApi('orderNotFound') }, { status: 404 })

    const items = await queryMany<any>(
      `
      SELECT oi.id, oi.product_id, oi.product_name, oi.product_sku, oi.variant_id, oi.variant_name,
             oi.sub_variant_id, oi.hsn_code, oi.gst_rate, oi.quantity, oi.unit_price, oi.mrp,
             oi.discount_pct, oi.discount_amount, oi.total_price,
             oi.taxable_amount, oi.cgst_amount, oi.sgst_amount, oi.igst_amount, oi.tax_amount,
             oi.buy_mode, oi.buy_unit, oi.sold_unit, oi.sold_unit_factor, oi.base_quantity, oi.is_digital,
             CASE WHEN psv.id IS NOT NULL THEN json_build_object(
               'id', psv.id,
               'sub_variant_name', psv.sub_variant_name,
               'sku', psv.sku,
               'inventory_quantity', psv.inventory_quantity
             ) ELSE NULL END AS sub_variant,
             CASE WHEN pv.id IS NOT NULL THEN json_build_object(
               'id', pv.id,
               'variant_name', pv.variant_name,
               'sku', pv.sku,
               'inventory_quantity', pv.inventory_quantity
             ) ELSE NULL END AS variant,
             CASE WHEN psv.id IS NULL AND pv.id IS NULL AND p.id IS NOT NULL THEN p.inventory_quantity ELSE NULL END AS inventory_quantity,
             -- Pieces of it the invoice (a correction draft: its invoice) took from the stock and still holds.
             (SELECT COALESCE(-SUM(it.quantity_change), 0) FROM inventory_transactions it
               WHERE it.reference_type = 'order' AND it.reference_id = $2 AND it.transaction_type IN ('sale', 'return')
                 AND it.product_id = oi.product_id AND it.variant_id IS NOT DISTINCT FROM oi.variant_id
                 AND it.sub_variant_id IS NOT DISTINCT FROM oi.sub_variant_id) AS held_quantity,
             p.fragile, p.hazardous, p.flammable
      FROM order_items oi
      LEFT JOIN product_sub_variants psv ON psv.id = oi.sub_variant_id
      LEFT JOIN product_variants pv ON pv.id = oi.variant_id
      LEFT JOIN products p ON p.id = oi.product_id
      WHERE oi.order_id = $1
      ORDER BY oi.created_at, oi.id
    `,
      [id, order.draft_of_id || id]
    )

    // An editor saves the names it is given, so it asks for the ones on the invoice.
    if (request.nextUrl.searchParams.get('names') === 'stored') return NextResponse.json({ order, items: items || [] })
    return NextResponse.json({ order, items: await localizeForStaff(items || [], STAFF_PRODUCT_LINE) })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed' }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const contactLine = await storeContactLine()
  const storeName = await (await import('@/lib/catalog/site-controls')).getStoreIdentity().then(i => i.name)
  const brand = await currentBrandNameAsync()
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'orders:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const raw = await request.json()
    const parsed = parseBody(patchSchema, raw)
    if (!parsed.ok) return parsed.response

    const d = parsed.data

    // Myntra / AJIO orders: status comes from the marketplace, and its courier ships them.
    if (d.status !== undefined || d.awb_number !== undefined) {
      const refusal = await marketplaceRefusalFor(id, d.awb_number !== undefined ? 'delhivery' : 'status')
      if (refusal) return NextResponse.json({ error: refusal }, { status: 409 })
    }

    // Plan-gated status transition validation.
    // Returns module (returns:read) is Growth+ — Basic plan cannot manually set return statuses.
    // Delhivery (delhivery:read) is available on all plans — delivery flow is always supported.
    if (d.status !== undefined) {
      const needsReturns = ['returned', 'return_received', 'return_in_transit'].includes(d.status)
      if (needsReturns && !hasScope(admin.role, admin.scopes, 'returns:read')) {
        return NextResponse.json(
          {
            error: `Setting status "${d.status}" requires the Returns module (Growth plan and above).`,
          },
          { status: 403 }
        )
      }
    }
    if (d.estimated_delivery_date !== undefined) {
      const current = await queryOne<any>(`SELECT status FROM orders WHERE id = $1`, [id])
      if (isFulfilledStatus(current?.status)) {
        return NextResponse.json({ error: 'Cannot change EDD on a delivered order' }, { status: 400 })
      }
    }

    const setClauses: string[] = []
    const values: any[] = []

    if (d.status !== undefined) {
      setClauses.push(`status = $${values.length + 1}`)
      values.push(d.status)
      // Stamp the lifecycle timestamp that matches the new status, but never clobber an
      // existing one (COALESCE) — the Delhivery sync may already have recorded the real
      // moment. Without this, a manual status change leaves delivered_at/shipped_at null,
      // which starves delivery-gated campaigns and the loyalty credit-delay clock.
      // 'granted' (digital) also stamps delivered_at — the shared "fulfilled" clock.
      const STATUS_STAMP: Record<string, string[]> = {
        confirmed: ['confirmed_at'],
        shipped: ['shipped_at'],
        delivered: ['delivered_at'],
        granted: ['granted_at', 'delivered_at'],
        cancelled: ['cancelled_at'],
      }
      for (const col of STATUS_STAMP[d.status] ?? []) setClauses.push(`${col} = COALESCE(${col}, NOW())`)
    }
    if (d.awb_number !== undefined) {
      setClauses.push(`awb_number = $${values.length + 1}`)
      values.push(d.awb_number)
      // Initialize the shipment tracking stage when an AWB is first attached, so the
      // tracking widget starts at "Shipment Created" (COALESCE never clobbers a
      // status the Delhivery sync already advanced).
      if (d.awb_number) {
        setClauses.push(`shipment_status = COALESCE(shipment_status, 'created')`)
        // Outside India a typed number is the store's own carrier's; the column's default is Delhivery.
        if (!(await getStoreRegion()).isIndia) {
          setClauses.push(`shipping_provider = CASE WHEN shipping_provider = 'delhivery' THEN '${MANUAL_PROVIDER_ID}' ELSE shipping_provider END`)
        }
      }
    }
    if (d.notes !== undefined) {
      setClauses.push(`notes = $${values.length + 1}`)
      values.push(d.notes)
    }
    if (d.estimated_delivery_date !== undefined) {
      setClauses.push(`estimated_delivery_date = $${values.length + 1}`)
      values.push(d.estimated_delivery_date)
    }
    if (d.cod_remitted !== undefined) {
      // true → stamp now; false → clear. No param needed (NOW()/NULL are literals).
      setClauses.push(d.cod_remitted ? `cod_remitted_at = NOW()` : `cod_remitted_at = NULL`)
    }
    const bill = (['export_shipping_bill_no', 'export_shipping_bill_date', 'export_port_code'] as const).filter(key => d[key] !== undefined)
    for (const key of bill) {
      setClauses.push(`${key} = $${values.length + 1}`)
      values.push(d[key] || null)
    }

    values.push(id)
    const updated = await queryOne<{ gclid: string | null; gbraid: string | null; wbraid: string | null }>(
      `UPDATE orders SET ${setClauses.join(', ')} WHERE id = $${values.length} RETURNING gclid, gbraid, wbraid`,
      values
    )
    if (d.status !== undefined && updated) await queueAdsConversion(id, updated)
    // The stored PDF has the old shipping bill; the next download draws it anew.
    if (bill.length) await queryOne(`UPDATE invoices SET pdf_url = NULL WHERE order_id = $1`, [id])
    // A parcel of the store's own carrier is delivered with its order.
    if (d.status === 'delivered' && updated) {
      await (await import('@/lib/shipping/manual-tracking')).markManualDelivered(id, admin.adminId).catch(() => {})
    }

    if (d.status === 'returned' || d.status === 'return_received') {
      // Only restore stock if the tenant's plan includes inventory management AND the
      // validation flag is on. Basic plan tenants don't have inventory:read and never
      // deducted (flag off), so there is nothing to reverse — keep the pair symmetric.
      const { inventoryValidationEnabled } = await getFeatureFlags()
      if (inventoryValidationEnabled && hasScope(admin.role, admin.scopes, 'inventory:read')) {
        restoreOrderStock(id).catch(() => {})
      }
    }

    if (d.estimated_delivery_date !== undefined) {
      const order = await queryOne<any>(
        `SELECT o.order_number, o.id, u.email, u.first_name, u.preferred_locale FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE o.id = $1 AND ${buyerContactSql()}`,
        [id]
      )
      if (order?.email) {
        const m = await mailFor('email', { kind: 'customer', email: order.email, preferred: order.preferred_locale ?? null })
        const dayMonth: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }
        const readableDate = m.f.date(d.estimated_delivery_date, dayMonth) // a calendar day: the same in every zone
        // The store's own sender and order page (business portal for a business customer).
        const from = await customerMailFromAsync()
        const orderLink = await m.url(await orderUrlById(id))
        const number = `#${order.order_number}`
        const strong = (chunks: string) => `<strong>${chunks}</strong>`
        const subject = m.t('deliveryDate.subject', { number })
        const html = mailShell({
          brand,
          ...m.frame,
          kicker: m.t('deliveryDate.kicker', { number }),
          title: m.t('deliveryDate.title'),
          content: `
          <p>${order.first_name ? m.t('deliveryDate.greeting', { name: order.first_name }) : m.t('deliveryDate.greetingNoName')}</p>
          <p>${m.t.markup('deliveryDate.updated', { number, strong })}</p>
          <div class="success">
            <p style="margin:0;font-size:14px;color:#374151;">${m.t('deliveryDate.newDate')}</p>
            <p style="margin:6px 0 0;font-size:22px;font-weight:700;color:#15803d;">${readableDate}</p>
          </div>
          <p>${m.t('deliveryDate.patience')}</p>
          <div class="cta"><a href="${orderLink}" class="button" style="color:#ffffff;">${m.t('deliveryDate.view')}</a></div>
          <p style="margin:24px 0 0;color:#666;">${m.t('deliveryDate.thanks')}<br>${m.t('deliveryDate.team', { brand })}</p>`,
          footerLines: [storeName !== brand ? storeName : '', contactLine],
        })

        await sendAuditedMail({
          from,
          to: order.email,
          subject,
          html,
          kind: 'order',
          templateName: 'edd_update',
          entityType: 'orders',
          entityId: id,
          locale: m.locale,
        }).catch(() => {})
      }
    }

    return NextResponse.json({ ok: true })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed' }, { status: 500 })
  }
}
