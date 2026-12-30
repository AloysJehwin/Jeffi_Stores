import { NextRequest, NextResponse } from '../../next'
import { requireAdminScope } from '../../auth'
import { queryOne, queryMany, query } from '@jeffi/tenancy'
import { gstinOf, isInterStateSupply, taxPaperRows } from '@jeffi/gst'
import { stackDiscounts, applyDiscount, lineItemExGst } from '../../lib/pricing'
import { roundStoreLine, roundStoreMoney } from '../../lib/doc-region'
import { lockNewDraft } from '../../lib/draft-locks'
import { getBusinessValues } from '../../lib/site-controls'
import { pickedLinePrice, unitDefaultOrderSql, unitScopeSql } from '@jeffi/api-contracts'
import { chargesGst, getStoreRegion, quoteNumberPrefix } from '../../lib/store-region'
import { entryNumber } from '../../lib/numbering'
import { splitAddress } from '../../lib/address-lines'
import { zonedToday } from '@jeffi/i18n'

function parseAddress(
  raw: string | null,
  fallbackState = ''
): {
  addr1: string
  addr2: string | null
  city: string
  state: string
  pincode: string | null
} {
  if (!raw) return { addr1: '', addr2: null, city: '', state: fallbackState, pincode: null }
  const parts = raw
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
  let pincode: string | null = null
  // The sign-up form writes "Karnataka, 560001"; typed by hand it may be "Karnataka 560001" or "Karnataka - 560001".
  const last = parts.at(-1)?.match(/^(.*?)[\s-]*(\d{6})$/)
  if (last) {
    parts.pop()
    pincode = last[2]
    if (last[1]) parts.push(last[1])
  }
  const state = parts.pop() || fallbackState
  const city = parts.pop() || ''
  const addr1 = parts[0] || ''
  const addr2 = parts.slice(1).join(', ') || null
  return { addr1, addr2, city, state, pincode }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await requireAdminScope(request, 'business_rfqs:write')
  if (admin instanceof NextResponse) return admin

  const rfq = await queryOne<any>(
    `SELECT r.*, u.first_name, u.last_name, u.email, u.phone, bp.company_name, bp.gst_number, bp.business_address
     FROM business_rfqs r
     JOIN users u ON u.id = r.user_id
     LEFT JOIN business_profiles bp ON bp.user_id = r.user_id
     WHERE r.id = $1`,
    [id]
  )
  if (!rfq) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (rfq.converted_quotation_id) return NextResponse.json({ error: 'Already converted' }, { status: 409 })

  // Load per-category business discounts for this user
  const discountRows = await queryMany<{ category_id: string; discount_pct: string }>(
    `SELECT category_id, discount_pct FROM business_discounts WHERE user_id = $1`,
    [rfq.user_id]
  )
  const discountMap: Record<string, number> = {}
  for (const row of discountRows) {
    discountMap[row.category_id] = Number(row.discount_pct)
  }

  const items = await queryMany<any>(
    `SELECT ri.*,
       p.name AS product_name, p.price_ex_gst AS product_price, p.base_price AS product_incl, p.mrp AS product_mrp,
       p.gst_percentage AS product_gst, p.hsn_code AS product_hsn,
       p.category_id AS product_category_id,
       p.discount_pct AS product_discount_pct,
       pv.variant_name, pv.price_ex_gst AS variant_price, pv.price AS variant_incl, pv.mrp AS variant_mrp, pv.sku AS variant_sku,
       pv.discount_pct AS variant_discount_pct,
       psv.sub_variant_name, psv.price_ex_gst AS sv_price, psv.price AS sv_incl, psv.mrp AS sv_mrp, psv.sku AS sv_sku,
       psv.discount_pct AS sv_discount_pct,
       pu.factor AS unit_factor, pu.dimension AS unit_dimension, pu.display_label AS unit_display_label
     FROM business_rfq_items ri
     LEFT JOIN products p ON p.id = ri.product_id
     LEFT JOIN product_variants pv ON pv.id = ri.variant_id
     LEFT JOIN product_sub_variants psv ON psv.id = ri.sub_variant_id
     -- ri.unit within the line's set in force; blank or 'unit' is that set's default
     LEFT JOIN LATERAL (
       SELECT pu.factor, pu.dimension, pu.display_label FROM product_units pu
        WHERE ${unitScopeSql('pu', 'ri.product_id', 'ri.variant_id', 'ri.sub_variant_id')}
          AND (lower(pu.unit) = lower(ri.unit) OR lower(COALESCE(ri.unit, '')) IN ('', 'unit'))
        ORDER BY ${unitDefaultOrderSql('pu')} LIMIT 1) pu ON true
     WHERE ri.rfq_id = $1
     ORDER BY ri.position, ri.created_at`,
    [id]
  )
  if (items.length === 0) return NextResponse.json({ error: 'RFQ has no items' }, { status: 400 })

  // Pick the latest counter offer regardless of sender — when admin converts
  // to a quotation, they're accepting whatever is on the table (whether the
  // last word came from admin or customer). Falls back to requested_price.
  const acceptedOfferRow = await queryOne<{ counter_items: any }>(
    `SELECT counter_items FROM rfq_messages
     WHERE rfq_id = $1 AND counter_items IS NOT NULL
     ORDER BY created_at DESC LIMIT 1`,
    [id]
  )
  // Map rfq_item_id → offered_price (incl-GST, same format as requested_price)
  const negotiatedPriceMap: Record<string, number> = {}
  if (acceptedOfferRow?.counter_items) {
    const ci = Array.isArray(acceptedOfferRow.counter_items)
      ? acceptedOfferRow.counter_items
      : JSON.parse(acceptedOfferRow.counter_items)
    for (const entry of ci) {
      if (entry.rfq_item_id && entry.offered_price != null) {
        negotiatedPriceMap[entry.rfq_item_id] = Number(entry.offered_price)
      }
    }
  }

  const { storeOrigin } = await import('../../lib/brand')
  const region = await getStoreRegion()
  const addr = region.isIndia
    ? parseAddress(rfq.business_address, (await storeOrigin()).state)
    : splitAddress(rfq.business_address, region.country)
  // Under any regime but Indian GST a catalogue or typed price is the price: every line's rate reads 0.
  const taxed = chargesGst(region)

  // The number's month and the quote's date are the store's, not the server's.
  const now = new Date()
  const quoteNumber = await entryNumber('quotation', { customer: 'business' }, async () => {
    const prefix = quoteNumberPrefix(now, region)
    const maxRow = await queryOne<{ max_seq: string | null }>(
      `SELECT MAX(CAST(split_part(quote_number, '/', 4) AS INTEGER)) AS max_seq FROM quotations WHERE quote_number LIKE $1 AND quote_number ~ '^([^/]*/){3}[0-9]{1,9}$'`,
      [prefix + '%']
    )
    return `${prefix}${(parseInt(maxRow?.max_seq || '0') || 0) + 1}`
  })
  const consigneeName = rfq.company_name || `${rfq.first_name} ${rfq.last_name}`.trim()

  let subtotal = 0
  let cgst = 0
  let sgst = 0

  const lineItems = items.map((item: any) => {
    const gstRate = taxed ? Number(item.product_gst ?? 18) : 0

    let baseRateExGst: number
    let discountPct: number

    // MRP ex-GST — rate anchor for the quotation.
    // Some products (e.g. Unbrako) store ex-GST values in the MRP column.
    // Detect: if mrp == price_ex_gst for the same level, the column is already ex-GST.
    const rawMrp = item.sv_mrp
      ? Number(item.sv_mrp)
      : item.variant_mrp
        ? Number(item.variant_mrp)
        : item.product_mrp
          ? Number(item.product_mrp)
          : 0
    const rawPriceExGst = item.sv_price
      ? Number(item.sv_price)
      : item.variant_price
        ? Number(item.variant_price)
        : item.product_price
          ? Number(item.product_price)
          : 0
    // Within 1 rupee of price_ex_gst and below the selling price, as no MRP is: already ex-GST, use as-is.
    // A screw of ₹5.00 is that near to its ₹4.24 before tax too, and its MRP holds the GST.
    const sellingIncl = Number(item.sv_incl || item.variant_incl || item.product_incl) || Math.round(rawPriceExGst * (100 + gstRate)) / 100
    const mrpIsAlreadyExGst = rawMrp > 0 && rawPriceExGst > 0 && Math.abs(rawMrp - rawPriceExGst) < 1 && rawMrp < sellingIncl - 0.01
    // If the selling unit has a factor (e.g. box=50 pieces), the DB price is
    // per base unit: scaled up, as the prices asked for and offered are per selling unit.
    const unitFactor = item.unit_factor != null ? Number(item.unit_factor) : 1
    // The MRP less the product's own discount where that is what the shop asks, else the shop's price itself.
    const listed = rawMrp > 0
      ? pickedLinePrice(mrpIsAlreadyExGst ? rawMrp * (1 + gstRate / 100) : rawMrp, sellingIncl, item.sv_discount_pct ?? item.variant_discount_pct ?? item.product_discount_pct)
      : null
    baseRateExGst = listed ? (listed.unit_price / (1 + gstRate / 100)) * unitFactor : 0

    // Business price ex-GST: product discount + B2B category discount stacked
    const productDisc = listed?.discount_pct ?? 0
    const b2bDisc = item.product_category_id ? (discountMap[item.product_category_id] ?? 0) : 0
    const businessDiscPct = stackDiscounts(productDisc, b2bDisc)
    const businessPriceExGst = baseRateExGst > 0 ? applyDiscount(baseRateExGst, businessDiscPct) : 0

    // Use negotiated price if customer accepted a counter offer, else fall back to requested price
    const effectivePriceInclGst =
      negotiatedPriceMap[item.id] ?? (item.requested_price ? Number(item.requested_price) : null)

    // A price agreed (incl. GST, per selling unit) is the rate itself, charged to the paisa: below the MRP, at or above it, or with none, no discount on top.
    const agreedExGst = effectivePriceInclGst != null ? effectivePriceInclGst / (1 + gstRate / 100) : null
    if (agreedExGst != null) {
      baseRateExGst = agreedExGst
      discountPct = 0
    } else {
      discountPct = businessDiscPct
      // No list price and no price asked for: what the shop sells it at, less the buyer's own discount.
      if (!baseRateExGst) {
        const [incl, exGst] = [[item.sv_incl, item.sv_price], [item.variant_incl, item.variant_price], [item.product_incl, item.product_price]]
          .map(prices => prices.map(v => Number(v) || 0))
          .find(([a, b]) => a || b) ?? [0, 0]
        baseRateExGst = (exGst || incl / (1 + gstRate / 100)) * unitFactor
        discountPct = b2bDisc
      }
    }

    const qty = Number(item.quantity)
    // Stored as every quotation line is, a pack's rate per piece and its factor: the invoice multiplies by the factor.
    const pack = unitFactor > 1 && (item.unit_dimension ?? 'count') === 'count' ? unitFactor : 1
    const rate = pack > 1 ? Math.round((baseRateExGst / pack) * 10000) / 10000 : baseRateExGst
    // Whole yen in a JPY store, as the quote's own lines and the invoice it converts to; a price agreed as agreed, not as its piece rate kept to four places.
    const amount = roundStoreLine(agreedExGst != null ? lineItemExGst(qty, agreedExGst, 0) : lineItemExGst(qty * pack, rate, discountPct), region.currency)
    const itemCgst = (amount * (gstRate / 2)) / 100
    const itemSgst = (amount * (gstRate / 2)) / 100

    subtotal += amount
    cgst += itemCgst
    sgst += itemSgst

    let description = item.description
    if (item.product_name && item.product_name !== item.description) {
      description = item.product_name
      if (item.variant_name) description += ` — ${item.variant_name}`
      if (item.sub_variant_name) description += ` / ${item.sub_variant_name}`
    }

    return {
      description,
      hsn_code: item.product_hsn || null,
      gst_rate: gstRate,
      quantity: qty,
      unit: item.unit_display_label || item.unit || 'Nos',
      buy_unit: item.unit || null,
      sold_unit_factor: pack > 1 ? pack : null,
      base_quantity: pack > 1 ? qty * pack : null,
      rate, // pre-discount rate, so admin can see original and adjust
      discount_pct: discountPct, // business discount shown separately on the quotation
      amount,
      product_id: item.product_id || null,
      variant_id: item.variant_id || null,
      sub_variant_id: item.sub_variant_id || null,
    }
  })

  // As on a typed quotation: the net and its unrounded tax, rounded once.
  const total = roundStoreMoney(subtotal + cgst + sgst, region.currency)
  // Indian GST by supplyStateCode: a business in another state bears the same tax as IGST.
  const igst = taxed && isInterStateSupply({ shipTo: addr.state, store: (await getBusinessValues()).businessStateCode }) ? cgst + sgst : 0
  if (igst) cgst = sgst = 0

  // The invoice takes it from here: in India only what is written as a GSTIN, as on the buyer's own orders.
  const buyerTaxId = region.isIndia ? gstinOf(rfq.gst_number) : rfq.gst_number || null

  const qt = await queryOne<any>(
    `INSERT INTO quotations (
      quote_number, quote_date, status,
      consignee_name, consignee_addr1, consignee_addr2, consignee_city, consignee_state,
      consignee_pincode, consignee_gstin, consignee_email, consignee_phone,
      buyer_same,
      buyer_name, buyer_addr1, buyer_addr2, buyer_city, buyer_state, buyer_pincode, buyer_gstin, buyer_email, buyer_phone,
      notes, subtotal, cgst_amount, sgst_amount, total_amount, created_by, igst_amount, currency
    ) VALUES ($1,$2,'draft',$3,$4,$5,$6,$7,$8,$9,$10,$11,true,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,$12,$13,$14,$15,$16,$17,$18,
      (SELECT public.store_currency()))
    RETURNING *`,
    [
      quoteNumber,
      zonedToday(region.timeZone, now),
      consigneeName,
      addr.addr1,
      addr.addr2,
      addr.city,
      addr.state,
      addr.pincode,
      buyerTaxId,
      rfq.email,
      rfq.phone || null,
      // Printed on the quotation: the customer's own words, and which request it answers.
      [rfq.notes, `Request ${rfq.rfq_number}`].filter(Boolean).join('\n\n'),
      subtotal.toFixed(4),
      cgst.toFixed(4),
      sgst.toFixed(4),
      total.toFixed(4),
      admin.adminId,
      igst.toFixed(4),
    ]
  )

  for (let idx = 0; idx < lineItems.length; idx++) {
    const li = lineItems[idx]
    await query(
      `INSERT INTO quotation_items
         (quotation_id, position, description, hsn_code, gst_rate, quantity, unit, buy_unit, sold_unit_factor, rate, discount_pct, amount, product_id, variant_id, sub_variant_id, base_quantity)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        qt!.id,
        idx,
        li.description,
        li.hsn_code,
        li.gst_rate,
        li.quantity,
        li.unit,
        li.buy_unit,
        li.sold_unit_factor,
        li.rate,
        li.discount_pct,
        li.amount,
        li.product_id,
        li.variant_id,
        li.sub_variant_id,
        li.base_quantity,
      ]
    )
  }

  await taxPaperRows({ query }, 'quotations', qt!.id, region)

  await query(`UPDATE business_rfqs SET status='converted', converted_quotation_id=$1, updated_at=NOW() WHERE id=$2`, [
    qt!.id,
    id,
  ])
  // The draft quotation belongs to the admin who converted the RFQ.
  await lockNewDraft(admin, 'quotation', qt!.id)

  // The buyer hears of it when the draft is finalised: that sends the mail.
  return NextResponse.json({ quotationId: qt!.id, quoteNumber: qt!.quote_number })
}
