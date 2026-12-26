import { documentUrl } from '../../lib/customer-links'
import { NextRequest, NextResponse } from '../../next'
import { authenticateAdmin } from '../../auth'
import { hasScope } from '../../lib/scopes'
import { query, queryMany, queryOne, withTransaction } from '@jeffi/tenancy'
import { isInterStateSupply, quotationParties, taxPaperRows } from '@jeffi/gst'
import { sendQuotationFinalizedEmail } from '../../lib/mail'
import { mailOutcome } from '../../lib/mail-outcome'
import { quotationReply } from '../../lib/reply-context'
import { enquiryQuoted } from '../../lib/enquiry'
import { getBusinessValues, getFeatureFlags } from '../../lib/site-controls'
import { z } from 'zod'
import { parseBody } from '../../lib/validate'
import {
  draftQuotationLineSchema,
  incompleteLineError,
  quotationLineRow,
  quotationTotals,
  insertQuotationItem,
} from '../../lib/invoice-line-items'
import { lineUnitJoinSql } from '../../lib/selling-unit'
import { announceLock, assertHolder, canDiscard, closeAfter, closeLock, draftLockResponse, epochFrom } from '../../lib/draft-locks'
import { getStoreRegion } from '../../lib/store-region'

const zText = z.string().nullish()
// What quotationParties reads.
const PARTY_FIELDS = ['consignee_state', 'consignee_gstin', 'buyer_same', 'buyer_name', 'buyer_addr1', 'buyer_city', 'buyer_state', 'buyer_gstin']
const patchQuotationSchema = z
  .object({
    quote_date: z.string().nullish(),
    status: z.string().trim().max(20).nullish(),
    consignee_name: z.string().trim().max(255).nullish(),
    consignee_addr1: zText,
    consignee_addr2: zText,
    consignee_city: zText,
    consignee_state: zText,
    consignee_gstin: zText,
    consignee_phone: zText,
    consignee_pincode: zText,
    consignee_email: z.string().email('Enter a valid email').or(z.literal('')).nullish(),
    buyer_same: z.boolean().nullish(),
    buyer_name: zText,
    buyer_addr1: zText,
    buyer_addr2: zText,
    buyer_city: zText,
    buyer_state: zText,
    buyer_gstin: zText,
    buyer_phone: zText,
    buyer_pincode: zText,
    buyer_email: z.string().email('Enter a valid email').or(z.literal('')).nullish(),
    notes: zText,
    items: z.array(draftQuotationLineSchema).optional(),
  })
  .superRefine((b, ctx) => {
    if (b.status === 'final' && b.items && b.items.length === 0)
      ctx.addIssue({ code: 'custom', path: ['items'], message: 'Add at least one line item before finalising' })
  })

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(_req)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'quotations:read'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const qt = await queryOne<any>(
      `SELECT q.*, EXISTS(SELECT 1 FROM business_rfqs WHERE converted_quotation_id = q.id) AS from_rfq
       FROM quotations q WHERE q.id = $1`,
      [id]
    )
    if (!qt) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const items = await queryMany(
      `
      SELECT qi.*,
        COALESCE(sv.inventory_quantity, pv.inventory_quantity, p.inventory_quantity) AS inventory_quantity,
        COALESCE(su.factor, qi.sold_unit_factor) AS sell_unit_factor,
        COALESCE(su.dimension, CASE WHEN qi.sold_unit_factor IS NOT NULL THEN 'count' END) AS sell_unit_dimension
      FROM quotation_items qi
      LEFT JOIN product_sub_variants sv   ON sv.id  = qi.sub_variant_id
      LEFT JOIN product_variants pv       ON pv.id  = qi.variant_id
      LEFT JOIN products p                ON p.id   = qi.product_id AND qi.variant_id IS NULL AND qi.sub_variant_id IS NULL
      -- buy_unit, else qi.unit, else the default, in the line's set in force
      ${lineUnitJoinSql('su', 'qi', ['qi.buy_unit', 'qi.unit'])}
      WHERE qi.quotation_id = $1
      ORDER BY qi.position
    `,
      [id]
    )
    return NextResponse.json({ quotation: qt, items: items || [] })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Failed' }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'quotations:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const existing = await queryOne<any>(
      `SELECT id, status, subtotal, cgst_amount, sgst_amount, igst_amount, total_amount, converted_order_id, currency,
              consignee_state, consignee_gstin, buyer_same, buyer_name, buyer_addr1, buyer_city, buyer_state, buyer_gstin
         FROM quotations WHERE id = $1`,
      [id]
    )
    if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const parsed = parseBody(patchQuotationSchema, await request.json(), `PATCH /api/admin/quotations/${id}`)
    if (!parsed.ok) return parsed.response
    const { items, ...fields } = parsed.data as Record<string, any> & { items?: z.infer<typeof draftQuotationLineSchema>[] }
    if (existing.converted_order_id && Array.isArray(items))
      return NextResponse.json(
        { error: 'This quotation was already converted to an invoice — its line items can no longer change' },
        { status: 409 }
      )
    // A draft may hold half-filled lines; a final quotation's lines must be complete.
    if ((fields.status ?? existing.status) !== 'draft' && (Array.isArray(items) || existing.status === 'draft')) {
      const lines = Array.isArray(items)
        ? items.map(i => ({ product_id: i.product_id, name: i.description, rate: i.rate }))
        : await queryMany<any>(
            `SELECT product_id, description AS name, rate FROM quotation_items WHERE quotation_id = $1 ORDER BY position`,
            [id]
          )
      const incomplete = incompleteLineError(lines)
      if (incomplete) return NextResponse.json({ error: incomplete }, { status: 400 })
    }

    let totals = {
      subtotal: existing.subtotal,
      cgst_amount: existing.cgst_amount,
      sgst_amount: existing.sgst_amount,
      igst_amount: existing.igst_amount,
      total_amount: existing.total_amount,
    }

    const { gstEnabled } = await getFeatureFlags()
    const region = await getStoreRegion()
    // Indian GST by supplyStateCode, for the parties the quotation now names; another party re-splits the tax.
    const parties = quotationParties({ ...existing, ...fields })
    const inter = region.isIndia && gstEnabled && isInterStateSupply({ ...parties, store: (await getBusinessValues()).businessStateCode })
    let rows: ReturnType<typeof quotationLineRow>[] | null = null
    if (Array.isArray(items)) {
      rows = items.map(item => quotationLineRow(item, gstEnabled, existing.currency))
      totals = quotationTotals(rows, existing.currency, inter)
    } else if (Number(existing.total_amount) === 0 || PARTY_FIELDS.some(f => f in fields)) {
      // Stored totals are zero (e.g. legacy RFQ-converted quotation), or the parties changed — recompute from existing items
      const existingItems = await queryMany<any>(
        `SELECT amount, gst_rate FROM quotation_items WHERE quotation_id = $1`,
        [id]
      )
      if (existingItems?.length) totals = quotationTotals(existingItems, existing.currency, inter)
    }

    const setClauses: string[] = ['updated_at = NOW()']
    const updateParams: any[] = []
    let pi = 1

    const textFields = [
      'quote_date',
      'status',
      'consignee_name',
      'consignee_addr1',
      'consignee_addr2',
      'consignee_city',
      'consignee_state',
      'consignee_gstin',
      'consignee_phone',
      'consignee_pincode',
      'consignee_email',
      'buyer_same',
      'buyer_name',
      'buyer_addr1',
      'buyer_addr2',
      'buyer_city',
      'buyer_state',
      'buyer_gstin',
      'buyer_phone',
      'buyer_pincode',
      'buyer_email',
      'notes',
    ]
    for (const field of textFields) {
      if (field in fields) {
        setClauses.push(`${field} = $${pi++}`)
        updateParams.push(fields[field])
      }
    }

    setClauses.push(
      `subtotal = $${pi++}`,
      `cgst_amount = $${pi++}`,
      `sgst_amount = $${pi++}`,
      `igst_amount = $${pi++}`,
      `total_amount = $${pi++}`
    )
    updateParams.push(totals.subtotal, totals.cgst_amount, totals.sgst_amount, totals.igst_amount, totals.total_amount)
    updateParams.push(id)

    // Header + line replace in one transaction so a failed insert never leaves an empty quote.
    const { qt, lock } = await withTransaction(async client => {
      if (rows) {
        await client.query(`DELETE FROM quotation_items WHERE quotation_id = $1`, [id])
        for (let idx = 0; idx < rows.length; idx++) await insertQuotationItem(client, id, idx, rows[idx])
      }
      const r = await client.query(
        `UPDATE quotations SET ${setClauses.join(', ')} WHERE id = $${pi} RETURNING *`,
        updateParams
      )
      const qt = r.rows[0]
      // New lines, or another state to send them to: the tax follows. Anything else keeps what was quoted.
      const tax = rows || 'consignee_state' in fields ? await taxPaperRows(client, 'quotations', id, region) : null
      if (tax) Object.assign(qt, { total_amount: tax.total_amount, tax_lines: tax.tax_lines, prices_include_tax: tax.prices_include_tax })
      // A draft is edited only by its lock holder; finalising ends the lock.
      let lock = null
      if (existing.status === 'draft' || qt?.status === 'draft') lock = await assertHolder(client, admin, 'quotation', id, { epoch: epochFrom(request) })
      if (existing.status === 'draft' && qt && qt.status !== 'draft') {
        await closeLock(client, admin, 'quotation', id, 'finalized')
        await enquiryQuoted(client, id)
      }
      return { qt, lock }
    })
    await announceLock(admin, 'quotation', id, lock)

    const savedItems = await queryMany(
      `
      SELECT qi.*,
        COALESCE(sv.inventory_quantity, pv.inventory_quantity, p.inventory_quantity) AS inventory_quantity,
        COALESCE(su.factor, qi.sold_unit_factor) AS sell_unit_factor,
        COALESCE(su.dimension, CASE WHEN qi.sold_unit_factor IS NOT NULL THEN 'count' END) AS sell_unit_dimension
      FROM quotation_items qi
      LEFT JOIN product_sub_variants sv   ON sv.id  = qi.sub_variant_id
      LEFT JOIN product_variants pv       ON pv.id  = qi.variant_id
      LEFT JOIN products p                ON p.id   = qi.product_id AND qi.variant_id IS NULL AND qi.sub_variant_id IS NULL
      -- buy_unit, else qi.unit, else the default, in the line's set in force
      ${lineUnitJoinSql('su', 'qi', ['qi.buy_unit', 'qi.unit'])}
      WHERE qi.quotation_id = $1
      ORDER BY qi.position
    `,
      [id]
    )

    // Final stands either way; the answer says whether the customer's mail went.
    const mail =
      fields.status === 'final' && qt?.consignee_email
        ? await mailOutcome(async () =>
            sendQuotationFinalizedEmail(
              qt.consignee_email,
              qt.consignee_name || 'Customer',
              qt.quote_number,
              Number(qt.total_amount),
              await documentUrl('quotation', qt.view_token),
              await quotationReply(qt)
            )
          )
        : null
    if (mail && !mail.emailed) console.error(`[admin/quotations/${id}] finalised email failed`, mail.emailError)

    return NextResponse.json({ quotation: qt, items: savedItems, ...mail })
  } catch (e: any) {
    const locked = draftLockResponse(e)
    if (locked) return locked
    console.error(`[admin/quotations/${(await params).id} PATCH] failed`, e)
    return NextResponse.json({ error: e?.message || 'Failed to update' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'quotations:write'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const existing = await queryOne<any>(`SELECT id, status FROM quotations WHERE id = $1`, [id])
    if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (existing.status !== 'draft')
      return NextResponse.json({ error: 'Only draft quotations can be deleted' }, { status: 400 })
    const denied = await withTransaction(c => canDiscard(admin, 'quotation', id, c))
    if (denied) return NextResponse.json(denied.body(), { status: 423 })

    // Detach any RFQ that points to this quotation before deleting
    await query(
      `UPDATE business_rfqs SET converted_quotation_id = NULL, status = 'reviewed' WHERE converted_quotation_id = $1`,
      [id]
    )

    await query(`DELETE FROM quotations WHERE id = $1`, [id])
    await closeAfter(admin, 'quotation', id, 'discarded')
    return NextResponse.json({ ok: true })
  } catch (e: any) {
    // FK violation fallback (shouldn't reach here after the detach above, but just in case)
    if (e?.code === '23503') {
      return NextResponse.json(
        {
          error:
            'This quotation was created from a business RFQ and cannot be deleted while that link exists. Please handle the RFQ first.',
        },
        { status: 409 }
      )
    }
    return NextResponse.json({ error: e?.message || 'Failed to delete' }, { status: 500 })
  }
}
