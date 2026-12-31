import type { PoolClient } from 'pg'
import { OPEN_PAYMENT_FOLLOWS } from '@jeffi/api-contracts/src/open-payment'
import { queryOne, queryMany, withTransaction } from '@/lib/shared/db'
import { calculateGST } from '@/lib/catalog/gst'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { resolveBuyNowItem } from '@/lib/orders/order-commit'
import { sellingUnitsFor } from '@/lib/catalog/unit-factor'
import { addonTotalsByItem } from '@/lib/catalog/product-addons'
import { logActivity } from '@/lib/shared/activity'
import { moneyText, orderCurrencySql, roundStoreMoney } from '@/lib/orders/store-money'
import { isRazorpayCurrency } from '@/lib/payments/razorpay-currency'
import { taxOrder, taxPreview } from '@/lib/tax/order-tax'
import { recalcOrderTotals } from './order-totals'
import { LINE_BUSINESS_PCT, lineBusinessShares, lineDiscounts } from './discount-share'
import { soldUnitPrice } from './unit-price'
import { ORDER_CHANNELS } from '@/lib/marketplace/types'
import { bookStockCorrection, piecesOnLines, stockCorrectionRefusal } from './stock-correction'
import { isPaid } from './unpaid'

// ── Product adjustments ─────────────────────────────────────────────────────
// On a CONFIRMED, not-yet-shipped order the admin changes several lines at once: switch a line to another
// product / variant / sub-variant / selling unit, change its quantity, or remove it. The customer approves;
// the net difference is refunded, collected, absorbed into the COD total, or waived; an order not paid yet moves no money, the
// customer pays the new total. Shipping stays as paid. The coupon is
// prorated by value (a removed or reduced line takes its share with it; it never grows); the business discount goes line by
// line, as a return gives it back: a kept line keeps its share, a changed quantity takes it pro rata, a removed line takes it
// along, a switched line keeps the old line's rate.
// Stock: an order whose goods were not taken yet has them deducted when it moves to processing. One whose goods already
// left (set back to Confirmed) books the difference when the change applies; staff are told when they make the change if
// the stock can't give it, in the sale's words, and the customer when they agree to it if it no longer can.

export type AdjAction = 'switch' | 'remove' | 'quantity'
export type Settlement = 'refund' | 'collect' | 'cod_adjust' | 'none'

export interface AdjLineInput {
  orderItemId: string
  action: AdjAction
  productId?: string
  variantId?: string | null
  subVariantId?: string | null
  unit?: string | null
  quantity?: number
}

interface ItemRow {
  id: string
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  product_name: string
  product_sku: string | null
  variant_name: string | null
  sub_variant_name: string | null
  quantity: string
  unit_price: string
  total_price: string
  mrp: string | null
  gst_rate: string | null
  hsn_code: string | null
  buy_mode: string | null
  buy_unit: string | null
  sold_unit: string | null
  sold_unit_factor: string | null
  is_digital: boolean | null
  business_pct?: string | null
}

export interface NewLine {
  productId: string
  variantId: string | null
  subVariantId: string | null
  productName: string
  sku: string | null
  variantName: string | null
  subVariantName: string | null
  unit: string | null
  factor: number
  quantity: number
  unitPrice: number
  total: number
  mrp: number | null
  gstRate: number | null
  hsn: string | null
  weightGrams: number | null
  packageType: string | null
  lengthCm: number | null
  breadthCm: number | null
  heightCm: number | null
}

export interface PreviewLine {
  orderItemId: string
  action: AdjAction
  old: { name: string; unit: string | null; factor: number; quantity: number; unitPrice: number; total: number; paid: number }
  new: (NewLine & { paid: number }) | null
  diff: number
}

export interface AdjustmentPreview {
  lines: PreviewLine[]
  oldSubtotal: number
  newSubtotal: number
  oldDiscount: number
  newDiscount: number
  newCouponDiscount: number
  newBusinessDiscount: number
  oldTotal: number
  newTotal: number
  netDiff: number
  settlementType: Settlement
  /** Not paid yet: nothing is refunded or collected, the customer pays newTotal instead of oldTotal. */
  unpaid: boolean
}

const ORDER_COLS = `id, order_number, user_id, status, payment_status, payment_mode, awb_number, is_igst,
  subtotal, discount_amount, business_discount_amount, shipping_amount, cod_fee_amount, total_amount, currency,
  tax_amount, prices_include_tax, shipping_address_snapshot`

const ITEM_COLS = `id, product_id, variant_id, sub_variant_id, product_name, product_sku, variant_name, sub_variant_name,
  quantity, unit_price, total_price, mrp, gst_rate, hsn_code, buy_mode, buy_unit, sold_unit, sold_unit_factor, is_digital`

export class AdjustmentError extends Error {
  constructor(message: string, public status = 400) {
    super(message)
  }
}

export const CHANGE_OUT_OF_STOCK = 'There is not enough stock for this change any more.'

/** Only Razorpay and UPI collect a difference so far, and they take rupees. */
export const CANNOT_COLLECT =
  'The customer would owe more, which cannot be collected online in this currency. Turn off "Settle payment" to keep what they paid, or cancel the order so that they place a new one.'

const eligible = (o: { status: string; awb_number: string | null }) => o.status === 'confirmed' && !o.awb_number

/** Name, SKU, MRP, GST, HSN, weight and size of a switch target (sub-variant → variant → product). */
async function loadTarget(productId: string, variantId: string | null, subVariantId: string | null) {
  return queryOne<any>(
    `SELECT p.name AS product_name, pv.variant_name, sv.sub_variant_name,
            COALESCE(NULLIF(sv.sku, ''), NULLIF(pv.sku, ''), p.sku) AS sku,
            COALESCE(sv.mrp, pv.mrp, p.mrp) AS mrp, p.gst_percentage, p.hsn_code,
            COALESCE(sv.weight_grams, pv.weight_grams, p.weight_grams) AS weight_grams,
            COALESCE(sv.package_type, pv.package_type, p.package_type) AS package_type,
            COALESCE(sv.length_cm, pv.length_cm, p.length_cm) AS length_cm,
            COALESCE(sv.breadth_cm, pv.breadth_cm, p.breadth_cm) AS breadth_cm,
            COALESCE(sv.height_cm, pv.height_cm, p.height_cm) AS height_cm,
            p.is_active AS product_active
       FROM products p
       LEFT JOIN product_variants pv ON pv.id = $2::uuid AND pv.product_id = p.id
       LEFT JOIN product_sub_variants sv ON sv.id = $3::uuid
      WHERE p.id = $1`,
    [productId, variantId, subVariantId]
  )
}

const num = (v: unknown) => (v == null || v === '' ? null : Number(v))

/** Price the proposal with the same rules as checkout and work out who owes whom. */
export async function previewAdjustment(
  orderId: string,
  input: AdjLineInput[],
  settlePayment: boolean
): Promise<AdjustmentPreview> {
  const { gstEnabled } = await getFeatureFlags()
  const order = await queryOne<any>(`SELECT ${ORDER_COLS} FROM orders WHERE id = $1`, [orderId])
  if (!order) throw new AdjustmentError('Order not found', 404)
  // Order money rounds at the order's own minor unit; GST figures keep round2.
  const money = (n: number) => roundStoreMoney(n, order.currency)
  if (!eligible(order)) throw new AdjustmentError('Only confirmed orders that have not shipped can be adjusted.')
  const items = await queryMany<ItemRow>(`SELECT ${ITEM_COLS}, ${LINE_BUSINESS_PCT} AS business_pct FROM order_items WHERE order_id = $1`, [orderId])
  const byId = new Map(items.map(i => [i.id, i]))

  const seen = new Set<string>()
  for (const l of input) {
    if (!byId.has(l.orderItemId)) throw new AdjustmentError('A changed line is not part of this order.')
    if (seen.has(l.orderItemId)) throw new AdjustmentError('Each order line can only be changed once per adjustment.')
    seen.add(l.orderItemId)
    if (byId.get(l.orderItemId)!.is_digital && l.action !== 'remove') throw new AdjustmentError('Digital items can only be removed.')
    if (l.action !== 'remove' && !(Number(l.quantity) > 0)) throw new AdjustmentError('Quantity must be more than 0.')
    if (l.action === 'switch' && !l.productId) throw new AdjustmentError('Pick the product to switch to.')
  }
  if (!input.length) throw new AdjustmentError('Nothing to change.')
  if (items.every(i => input.some(l => l.orderItemId === i.id && l.action === 'remove')))
    throw new AdjustmentError('Removing every item cancels the order — cancel it instead.')

  // New lines: switch targets priced like checkout; quantity changes keep the price the customer paid per unit.
  const switches = input.filter(l => l.action === 'switch')
  const units = await sellingUnitsFor(switches.map(l => ({ productId: l.productId, variantId: l.variantId, subVariantId: l.subVariantId, unit: l.unit })))
  const newLines = new Map<string, NewLine>()
  for (const [k, l] of switches.entries()) {
    const u = units[k]
    const priced = await resolveBuyNowItem({
      productId: l.productId!,
      variantId: l.variantId || null,
      subVariantId: l.subVariantId || null,
      qty: Number(l.quantity),
      buyMode: u.unit || 'unit',
      buyUnit: u.unit,
      gstEnabled,
    })
    if (!priced.ok) throw new AdjustmentError(priced.error)
    const t = await loadTarget(l.productId!, l.variantId || null, l.subVariantId || null)
    if (!t) throw new AdjustmentError('Product not found.')
    const name = [t.product_name, t.variant_name, t.sub_variant_name].filter(Boolean).join(' - ')
    const qty = Number(l.quantity)
    newLines.set(l.orderItemId, {
      productId: l.productId!, variantId: l.variantId || null, subVariantId: l.subVariantId || null,
      productName: name, sku: t.sku ?? null, variantName: t.variant_name ?? null, subVariantName: t.sub_variant_name ?? null,
      unit: u.unit, factor: u.factor, quantity: qty, unitPrice: priced.item.price, total: money(priced.item.price * qty),
      mrp: num(t.mrp), gstRate: gstEnabled ? Number(t.gst_percentage ?? 0) : null, hsn: t.hsn_code ?? null,
      weightGrams: num(t.weight_grams), packageType: t.package_type ?? null,
      lengthCm: num(t.length_cm), breadthCm: num(t.breadth_cm), heightCm: num(t.height_cm),
    })
  }
  for (const l of input.filter(x => x.action === 'quantity')) {
    const it = byId.get(l.orderItemId)!
    const qty = Number(l.quantity)
    newLines.set(l.orderItemId, {
      productId: it.product_id, variantId: it.variant_id, subVariantId: it.sub_variant_id, productName: it.product_name,
      sku: it.product_sku, variantName: it.variant_name, subVariantName: it.sub_variant_name, unit: it.sold_unit,
      factor: Number(it.sold_unit_factor) || 1, quantity: qty, unitPrice: money(soldUnitPrice(it)), total: money(soldUnitPrice(it) * qty),
      mrp: num(it.mrp), gstRate: num(it.gst_rate), hsn: it.hsn_code, weightGrams: null, packageType: null,
      lengthCm: null, breadthCm: null, heightCm: null,
    })
  }

  const oldSubtotal = money(items.reduce((s, i) => s + Number(i.total_price), 0))
  const changed = new Set(input.map(l => l.orderItemId))
  const newSubtotal = money(
    items.filter(i => !changed.has(i.id)).reduce((s, i) => s + Number(i.total_price), 0) +
      [...newLines.values()].reduce((s, n) => s + n.total, 0)
  )
  const coupon = Number(order.discount_amount || 0)
  const biz = Number(order.business_discount_amount || 0)
  const oldDiscount = money(coupon + biz)
  // Each line's business share goes with it: kept as it is, pro rata to what the line now costs, or gone with the line.
  const bizShares = biz > 0 ? lineBusinessShares(order, items) : new Map<string, number>()
  const carriedBiz = money(
    items.reduce((s, i) => {
      const share = bizShares.get(i.id) ?? 0
      if (!changed.has(i.id)) return s + share
      const n = newLines.get(i.id)
      return n && Number(i.total_price) > 0 ? s + (share * n.total) / Number(i.total_price) : s
    }, 0)
  )
  const couponRate = oldSubtotal > 0 ? coupon / oldSubtotal : 0
  // Settled: the coupon's rate carries over, capped at the original amount, and the business discount line by line. Waived:
  // the customer pays exactly what they paid before, so the discount absorbs the difference, the business part first.
  const newDiscount = settlePayment
    ? money(Math.min(coupon, couponRate * newSubtotal) + carriedBiz)
    : money(Math.max(0, newSubtotal - (oldSubtotal - oldDiscount)))
  const newBusinessDiscount = settlePayment ? carriedBiz : money(Math.min(carriedBiz, newDiscount))
  const newCouponDiscount = money(newDiscount - newBusinessDiscount)
  const extras = Number(order.shipping_amount || 0) + Number(order.cod_fee_amount || 0)
  // Services and warranties stay with their line; a line taken out takes its own along.
  const removed = new Set(input.filter(l => l.action === 'remove').map(l => l.orderItemId))
  const addons = [...(await addonTotalsByItem(items.map(i => i.id)))]
  const sumOf = (list: [string, number][]) => money(list.reduce((s, [, amount]) => s + amount, 0))
  const keptAddons = addons.filter(([id]) => !removed.has(id))
  const oldTotal = money(Number(order.total_amount))
  // Prices without the tax (an American store): the tax on top changes with the lines.
  const taxed =
    order.prices_include_tax === false
      ? await taxPreview({
          lines: [
            ...items.filter(i => !changed.has(i.id)).map(i => ({ productId: i.product_id, amount: Number(i.total_price) })),
            ...[...newLines.values()].map(l => ({ productId: l.productId, amount: l.total })),
            ...keptAddons.map(([, amount]) => ({ amount })),
          ],
          discount: newDiscount,
          shipping: extras,
          country: order.shipping_address_snapshot?.country_code,
          state: order.shipping_address_snapshot?.state,
          taxed: true,
        })
      : null
  const addedTax = taxed?.added ?? 0
  const newTotal = money(Math.max(0, newSubtotal - newDiscount + extras) + sumOf(keptAddons) + addedTax)
  const goneAddons = sumOf(addons.filter(([id]) => removed.has(id)))
  const netDiff = money(newSubtotal - newDiscount - (oldSubtotal - oldDiscount) - goneAddons + (taxed ? addedTax - Number(order.tax_amount) : 0))

  const isCod = order.payment_mode === 'cod' && order.payment_status !== 'paid'
  const unpaid = !isPaid(order.payment_status)
  const settlementType: Settlement =
    !settlePayment || netDiff === 0 ? 'none' : isCod ? 'cod_adjust' : unpaid ? 'none' : netDiff < 0 ? 'refund' : 'collect'
  if (settlementType === 'refund' && order.payment_status !== 'paid')
    throw new AdjustmentError('This order is not paid online, so there is nothing to refund — turn off "Settle payment".')
  if (settlementType === 'collect' && !isRazorpayCurrency(order.currency)) throw new AdjustmentError(CANNOT_COLLECT)
  const asRows = input.map(l => ({ action: l.action, order_item_id: l.orderItemId, new_line: newLines.get(l.orderItemId) ?? null }))
  const short = await correctionRefusal(orderId, asRows, gstEnabled, order.is_igst)
  if (short) throw new AdjustmentError(short, 409)

  // Each line's part of the discount before and after, as a return gives it back; a switched line keeps the old line's rate.
  const before = lineDiscounts(order, items)
  const after = lineDiscounts({ discount_amount: newCouponDiscount, business_discount_amount: newBusinessDiscount, currency: order.currency }, [
    ...items.filter(i => !changed.has(i.id)),
    ...[...newLines].map(([id, n]) => ({ id, total_price: n.total, business_pct: byId.get(id)?.business_pct })),
  ])
  const lines: PreviewLine[] = input.map(l => {
    const it = byId.get(l.orderItemId)!
    const oldTotalLine = Number(it.total_price)
    const oldPaid = money(oldTotalLine - (before.get(it.id) ?? 0))
    const n = newLines.get(l.orderItemId) ?? null
    const newPaid = n ? money(n.total - (after.get(l.orderItemId) ?? 0)) : 0
    return {
      orderItemId: l.orderItemId,
      action: l.action,
      old: { name: it.product_name, unit: it.sold_unit, factor: Number(it.sold_unit_factor) || 1, quantity: Number(it.quantity), unitPrice: money(soldUnitPrice(it)), total: oldTotalLine, paid: oldPaid },
      new: n ? { ...n, paid: newPaid } : null,
      diff: money(newPaid - oldPaid),
    }
  })
  return {
    lines, oldSubtotal, newSubtotal, oldDiscount, newDiscount, newCouponDiscount, newBusinessDiscount,
    oldTotal, newTotal, netDiff, settlementType, unpaid,
  }
}

/** Store a proposal for the customer to approve. One open adjustment per order. */
export async function createAdjustment(params: {
  orderId: string
  lines: AdjLineInput[]
  settlePayment: boolean
  adminId?: string | null
  adminNotes?: string | null
}): Promise<{ id: string; preview: AdjustmentPreview }> {
  const preview = await previewAdjustment(params.orderId, params.lines, params.settlePayment)
  const open = await queryOne(
    `SELECT 1 FROM order_adjustments WHERE order_id = $1 AND status IN ('pending_customer','awaiting_payment')
     UNION ALL SELECT 1 FROM variant_change_requests WHERE order_id = $1 AND status IN ('pending_customer','awaiting_payment')`,
    [params.orderId]
  )
  if (open) throw new AdjustmentError('This order already has a change waiting for the customer. Cancel it first.', 409)
  const id = await withTransaction(async client => {
    const r = await client.query(
      `INSERT INTO order_adjustments (order_id, requested_by_admin_id, settle_payment, settlement_type, net_diff,
         old_subtotal, new_subtotal, old_discount, new_discount, new_business_discount, old_total, new_total, admin_notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [params.orderId, params.adminId ?? null, params.settlePayment, preview.settlementType, preview.netDiff,
        preview.oldSubtotal, preview.newSubtotal, preview.oldDiscount, preview.newCouponDiscount, preview.newBusinessDiscount,
        preview.oldTotal, preview.newTotal, params.adminNotes ?? null]
    )
    const adjId = r.rows[0].id as string
    for (const l of preview.lines) {
      const n = l.new
      await client.query(
        `INSERT INTO order_adjustment_lines (adjustment_id, order_item_id, action, old_snapshot, new_product_id, new_variant_id,
           new_sub_variant_id, new_unit, new_unit_factor, new_quantity, new_unit_price, new_line, old_total, new_total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [adjId, l.orderItemId, l.action, JSON.stringify(l.old), n?.productId ?? null, n?.variantId ?? null,
          n?.subVariantId ?? null, n?.unit ?? null, n?.factor ?? null, n?.quantity ?? null, n?.unitPrice ?? null,
          n ? JSON.stringify(n) : null, l.old.total, n?.total ?? 0]
      )
    }
    return adjId
  })
  return { id, preview }
}

type AdjRow = { action: AdjAction; order_item_id: string; new_line: NewLine | null }

// An adjustment's lines written onto the order.
async function writeLines(client: PoolClient, orderId: string, lines: AdjRow[], gstEnabled: boolean, isIgst: boolean) {
  for (const l of lines) {
    if (l.action === 'remove') {
      await client.query(`DELETE FROM order_items WHERE id = $1 AND order_id = $2`, [l.order_item_id, orderId])
      continue
    }
    const n = l.new_line as NewLine
    const gstRate = Number(n.gstRate ?? 0)
    const gst = gstEnabled && gstRate > 0 ? calculateGST(n.total, gstRate, isIgst) : null
    const tax = [gst ? gst.taxableAmount : gstEnabled ? n.total : 0, gst?.cgst ?? 0, gst?.sgst ?? 0, gst?.igst ?? 0, gst?.totalTax ?? 0]
    if (l.action === 'quantity') {
      await client.query(
        `UPDATE order_items SET quantity = $1, total_price = $2, taxable_amount = $3, cgst_amount = $4, sgst_amount = $5,
           igst_amount = $6, tax_amount = $7, base_quantity = $8 * COALESCE(sold_unit_factor, 1)
         WHERE id = $9 AND order_id = $10`,
        [n.quantity, n.total, ...tax, n.quantity, l.order_item_id, orderId]
      )
      continue
    }
    await client.query(
      `UPDATE order_items SET product_id = $1, variant_id = $2, sub_variant_id = $3, product_name = $4, product_sku = $5,
         variant_name = $6, sub_variant_name = $7, quantity = $8, unit_price = $9, total_price = $10, mrp = $11,
         gst_rate = $12, hsn_code = COALESCE($13, hsn_code), taxable_amount = $14, cgst_amount = $15, sgst_amount = $16,
         igst_amount = $17, tax_amount = $18, buy_mode = $19, buy_unit = $20, sold_unit = $21, sold_unit_factor = $22,
         base_quantity = $23, discount_amount = 0, discount_pct = 0, applied_rules = NULL,
         weight_grams = $24, package_type = $25, length_cm = $26, breadth_cm = $27, height_cm = $28
       WHERE id = $29 AND order_id = $30`,
      [n.productId, n.variantId, n.subVariantId, n.productName, n.sku, n.variantName, n.subVariantName, n.quantity,
        n.unitPrice, n.total, n.mrp, gstEnabled ? gstRate : null, n.hsn, ...tax, n.unit || 'unit', n.unit, n.unit,
        n.factor, n.quantity * n.factor, n.weightGrams, n.packageType, n.lengthCm, n.breadthCm, n.heightCm,
        l.order_item_id, orderId]
    )
  }
}

const UNDONE = Symbol('undone')

/** For an order whose goods already left: the sale's refusal when the stock can't give what these lines add, found by
 *  writing them and their correction and undoing it all. Null when it can, or when the goods were never taken. */
async function correctionRefusal(orderId: string, lines: AdjRow[], gstEnabled: boolean, isIgst: boolean): Promise<string | null> {
  try {
    await withTransaction(async client => {
      const held = await piecesOnLines(client, orderId)
      if (held) {
        await writeLines(client, orderId, lines, gstEnabled, isIgst)
        await bookStockCorrection(client, orderId, held)
      }
      throw UNDONE
    })
  } catch (e) {
    if (e === UNDONE) return null
    const short = stockCorrectionRefusal(e)
    if (short) return short.error
    throw e
  }
  return null
}

/** Before the customer pays for a change: the sale's refusal when the stock no longer gives what it adds. */
export async function adjustmentStockRefusal(adjId: string): Promise<string | null> {
  const { gstEnabled } = await getFeatureFlags()
  const adj = await queryOne<any>(`SELECT a.order_id, o.is_igst FROM order_adjustments a JOIN orders o ON o.id = a.order_id WHERE a.id = $1`, [adjId])
  if (!adj) return null
  const lines = await queryMany<AdjRow>(`SELECT action, order_item_id, new_line FROM order_adjustment_lines WHERE adjustment_id = $1`, [adjId])
  return correctionRefusal(adj.order_id, lines, gstEnabled, adj.is_igst)
}

// The goods already left and the stock no longer gives what the change adds: nothing was written.
function stockRefused(e: unknown): { applied: boolean; reason?: string } {
  if (stockCorrectionRefusal(e)) return { applied: false, reason: 'out_of_stock' }
  throw e
}

/** Apply an approved adjustment to the order (idempotent; re-checks the order is still adjustable). */
export async function applyAdjustment(adjId: string, actorAdminId?: string | null): Promise<{ applied: boolean; reason?: string }> {
  const { gstEnabled } = await getFeatureFlags()
  return withTransaction(async (client: PoolClient) => {
    const adj = (await client.query(`SELECT * FROM order_adjustments WHERE id = $1 FOR UPDATE`, [adjId])).rows[0]
    if (!adj) return { applied: false, reason: 'not_found' }
    if (adj.status === 'applied') return { applied: false, reason: 'already_applied' }
    if (adj.status === 'rejected' || adj.status === 'cancelled') return { applied: false, reason: 'not_active' }
    const order = (await client.query(`SELECT ${ORDER_COLS} FROM orders WHERE id = $1 FOR UPDATE`, [adj.order_id])).rows[0]
    if (!order) return { applied: false, reason: 'order_not_found' }
    if (!eligible(order)) return { applied: false, reason: 'order_not_eligible' }

    const held = await piecesOnLines(client, adj.order_id)
    const lines = (await client.query(`SELECT * FROM order_adjustment_lines WHERE adjustment_id = $1`, [adjId])).rows
    await writeLines(client, adj.order_id, lines, gstEnabled, order.is_igst)
    await bookStockCorrection(client, adj.order_id, held)
    const resummed = await recalcOrderTotals(client, adj.order_id, gstEnabled, {
      coupon: Number(adj.new_discount),
      business: Number(adj.new_business_discount),
    })
    const total = (await taxOrder(client, adj.order_id, true))?.total_amount ?? resummed
    await client.query(OPEN_PAYMENT_FOLLOWS, [adj.order_id])
    await client.query(`UPDATE order_adjustments SET status = 'applied', applied_at = NOW(), updated_at = NOW() WHERE id = $1`, [adjId])
    // Our invoice is drawn again from the changed order under its number. One registered for e-invoicing (IRN) stays as it
    // is (the order page asks for a credit note), and a marketplace's own invoice is never ours to redraw.
    await client.query(
      `UPDATE invoices i SET pdf_url = NULL, updated_at = NOW() FROM orders o
        WHERE i.order_id = $1 AND o.id = i.order_id AND (o.irn IS NULL OR o.irn_status = 'cancelled') AND NOT (COALESCE(o.source, '') = ANY($2::text[]))`,
      [adj.order_id, ORDER_CHANNELS]
    )
    if (order.user_id) {
      const diff = Math.abs(Number(adj.net_diff))
      logActivity({
        userId: order.user_id,
        actorId: actorAdminId ?? null,
        kind: 'order_adjustment',
        referenceId: adj.order_id,
        referenceType: 'orders',
        summary: `Order #${order.order_number} adjusted (${lines.length} line${lines.length === 1 ? '' : 's'}, ${adj.settlement_type} ${moneyText(diff, order.currency, diff.toFixed(2))})`,
        metadata: { adjId, settlement: adj.settlement_type, netDiff: Number(adj.net_diff), newTotal: total },
      }).catch(() => {})
    }
    return { applied: true }
  }).catch(stockRefused)
}

/**
 * The customer paid the extra (verify callback or webhook): record the payment, credit the tenant's share for
 * platform-collected tenants, then apply.
 */
export async function settleAdjustmentPayment(params: {
  razorpayOrderId: string
  razorpayPaymentId: string
  amountPaise: number
  tenant?: { tenantId?: string | null; slug?: string | null } | null
  /** Another gateway (UPI): the payment row's gateway/method and who books the store's share. */
  gw?: { gateway: string; method: string; book?: (p: { paymentId: string; grossInr: number; orderRef: string; orderId: string }) => Promise<void> }
}): Promise<{ applied: boolean; reason?: string }> {
  const adj = await queryOne<any>(
    `SELECT a.*, o.order_number FROM order_adjustments a JOIN orders o ON o.id = a.order_id WHERE a.razorpay_order_id = $1`,
    [params.razorpayOrderId]
  )
  if (!adj) return { applied: false, reason: 'no_request' }
  if (adj.status === 'applied') return { applied: false, reason: 'already_applied' }
  const amount = params.amountPaise > 0 ? params.amountPaise / 100 : Math.abs(Number(adj.net_diff))
  const inserted = await queryOne(
    `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, gateway_response, currency)
     VALUES ($1, $5, $6, $2, $3, 'completed', $4, ${orderCurrencySql('$1')})
     ON CONFLICT (transaction_id) DO NOTHING RETURNING id`,
    [adj.order_id, params.razorpayPaymentId, amount.toFixed(2),
      JSON.stringify({ purpose: 'order_adjustment', adjustmentId: adj.id, razorpay_order_id: params.razorpayOrderId, razorpay_payment_id: params.razorpayPaymentId }),
      params.gw?.method ?? 'razorpay', params.gw?.gateway ?? 'razorpay']
  )
  await queryOne(`UPDATE order_adjustments SET razorpay_payment_id = $1, updated_at = NOW() WHERE id = $2 RETURNING id`, [params.razorpayPaymentId, adj.id])
  if (inserted && params.gw) {
    await params.gw.book?.({ paymentId: params.razorpayPaymentId, grossInr: amount, orderRef: `${adj.order_number}#adj-${String(adj.id).slice(0, 8)}`, orderId: adj.order_id })
      .catch(e => console.error('[order-adjustment] ledger record failed', e))
  } else if (inserted && params.tenant?.tenantId) {
    const { recordCapturedPayment } = await import('@/lib/payments/route-settlement')
    const { resolveRazorpayCreds } = await import('@/lib/integrations/resolve')
    const { isOwn } = await resolveRazorpayCreds(params.tenant.tenantId).catch(() => ({ isOwn: false }))
    await recordCapturedPayment({
      tenantId: params.tenant.tenantId,
      tenantSlug: params.tenant.slug ?? '',
      orderRef: `${adj.order_number}#adj-${String(adj.id).slice(0, 8)}`,
      orderId: adj.order_id,
      paymentId: params.razorpayPaymentId,
      grossInr: amount,
      collectedOn: isOwn ? 'own' : 'platform',
    }).catch(e => console.error('[order-adjustment] ledger record failed', e))
  }
  return applyAdjustment(adj.id)
}
