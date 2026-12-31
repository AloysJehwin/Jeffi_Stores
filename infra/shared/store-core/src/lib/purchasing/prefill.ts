// Seed lines for the New PO form (duplicate a PO, or draft from reorder suggestions).
// Quantities on the form are in purchase units; stored PO quantities are base units.

import { gstRateValue } from '@/lib/catalog/gst-rates'

export interface PrefillLine {
  product_id: string
  variant_id: string
  sub_variant_id: string
  product_name: string
  sku: string
  quantity: string
  tax_rate: string
  hsn_code: string
  mrp: number
  sell_unit_label: string
  sell_unit_dimension: string
  purchase_unit: string
  purchase_unit_factor: string
  line_total_incl_gst: string
  gst_inclusive: boolean
  /** The supplier's own code for the item. */
  supplier_sku?: string
  /** The supplier's price, ex GST per base unit, so the total can follow the quantity. */
  unit_cost_hint?: number
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const num = (v: unknown) => {
  const x = typeof v === 'number' ? v : parseFloat(String(v ?? ''))
  return Number.isFinite(x) ? x : 0
}
const r2 = (x: number) => Math.round(x * 100) / 100
const r3 = (x: number) => Math.round(x * 1000) / 1000
const str = (v: unknown) => (v == null ? '' : String(v))

/** A supplier price (per base unit, ex GST unless flagged inclusive) as ex GST. */
export const exGstCost = (unitCost: unknown, gstInclusive: unknown, taxRate: unknown) => {
  const cost = num(unitCost)
  return gstInclusive ? cost / (1 + num(taxRate) / 100) : cost
}

/** The GST-inclusive total of qty purchase units at an ex-GST cost per base unit; 0 when either is missing. */
export const lineTotal = (exGst: number, qtyPu: unknown, factor: unknown, taxRate: unknown) => {
  const q = num(qtyPu)
  return exGst > 0 && q > 0 ? r2(exGst * q * (num(factor) || 1) * (1 + num(taxRate) / 100)) : 0
}

/** `pid:vid:svid:qty,...` (empty ids allowed, qty in base units), capped at 50 lines. */
export function parsePrefillLines(raw: string | null | undefined) {
  if (!raw) return []
  const out: { product_id: string; variant_id: string | null; sub_variant_id: string | null; quantity: number }[] = []
  for (const part of raw.split(',').slice(0, 50)) {
    const [pid, vid, svid, qty] = part.split(':')
    if (!pid || !UUID.test(pid)) continue
    if ((vid && !UUID.test(vid)) || (svid && !UUID.test(svid))) continue
    const q = num(qty)
    if (q <= 0) continue
    out.push({ product_id: pid, variant_id: vid || null, sub_variant_id: svid || null, quantity: q })
  }
  return out
}

/** A copy of an existing PO line: same purchase unit, quantity and price. */
export function duplicateLine(it: Record<string, unknown>): PrefillLine {
  const factor = num(it.purchase_unit_factor) || 1
  const tax = num(it.tax_rate)
  const stored = it.line_total_incl_gst == null ? null : num(it.line_total_incl_gst)
  // Older lines have no entered total: total_cost already includes tax.
  const inclusive = stored == null ? true : it.gst_inclusive !== false
  return {
    product_id: str(it.product_id),
    variant_id: str(it.variant_id),
    sub_variant_id: str(it.sub_variant_id),
    product_name: str(it.product_name),
    sku: str(it.sku),
    quantity: String(r3(num(it.quantity) / factor)),
    tax_rate: gstRateValue(tax),
    hsn_code: str(it.hsn_code),
    mrp: num(it.mrp),
    sell_unit_label: str(it.sell_unit_label),
    sell_unit_dimension: str(it.sell_unit_dimension),
    purchase_unit: str(it.purchase_unit),
    purchase_unit_factor: String(factor),
    line_total_incl_gst: String(r2(stored ?? num(it.total_cost))),
    gst_inclusive: inclusive,
    supplier_sku: str(it.supplier_sku),
  }
}

/** A new line for a catalogue leaf; priced from the supplier's last buy price when there is one. */
export function reorderLine(
  leaf: Record<string, unknown>,
  supplierPrice: Record<string, unknown> | null,
  baseQty: number
): PrefillLine {
  const factor = num(supplierPrice?.purchase_unit_factor) || 1
  const qtyPu = Math.max(1, Math.ceil(r3(baseQty / factor)))
  const tax = num(leaf.gst)
  const names = [leaf.variant_name, leaf.sub_variant_name].filter(Boolean).join(' / ')
  const exGst = exGstCost(supplierPrice?.unit_cost, supplierPrice?.gst_inclusive, tax)
  const total = lineTotal(exGst, qtyPu, factor, tax)
  return {
    product_id: str(leaf.product_id),
    variant_id: str(leaf.variant_id),
    sub_variant_id: str(leaf.sub_variant_id),
    product_name: names ? `${leaf.name} — ${names}` : str(leaf.name),
    sku: str(leaf.sku),
    quantity: String(qtyPu),
    tax_rate: gstRateValue(tax),
    hsn_code: str(leaf.hsn_code),
    mrp: num(leaf.mrp),
    sell_unit_label: str(leaf.sell_unit_label),
    sell_unit_dimension: str(leaf.sell_unit_dimension),
    purchase_unit: str(supplierPrice?.purchase_unit),
    purchase_unit_factor: String(factor),
    line_total_incl_gst: total ? String(total) : '',
    gst_inclusive: true,
    supplier_sku: str(supplierPrice?.supplier_sku),
    unit_cost_hint: exGst || undefined,
  }
}

/** The parts of a supplier catalogue row a PO line needs. */
export interface CatalogueLineSource {
  product_id: string
  line_variant_id: string | null
  sub_variant_id: string | null
  product_name: string
  variant_name: string | null
  sub_variant_name: string | null
  sku: string | null
  supplier_sku: string | null
  unit_cost: number
  gst_inclusive: boolean
  moq: number | null
  purchase_unit: string | null
  purchase_unit_factor: number
  gst: number
  hsn_code: string | null
  mrp: number
  sell_unit_label: string | null
  sell_unit_dimension: string | null
  suggested_qty: number | null
}

/** A line from the supplier's catalogue at its price: the reorder suggestion, else the MOQ, else one purchase unit. */
export function catalogueLine(row: CatalogueLineSource, qtyPu?: number): PrefillLine {
  const factor = num(row.purchase_unit_factor) || 1
  const qty = Math.max(1, Math.ceil(num(qtyPu ?? (row.suggested_qty || row.moq || 1))))
  const tax = num(row.gst)
  const exGst = exGstCost(row.unit_cost, row.gst_inclusive, tax)
  const total = lineTotal(exGst, qty, factor, tax)
  const names = [row.variant_name, row.sub_variant_name].filter(Boolean).join(' / ')
  return {
    product_id: row.product_id,
    variant_id: str(row.line_variant_id),
    sub_variant_id: str(row.sub_variant_id),
    product_name: names ? `${row.product_name} — ${names}` : row.product_name,
    sku: str(row.sku),
    quantity: String(qty),
    tax_rate: gstRateValue(tax),
    hsn_code: str(row.hsn_code),
    mrp: num(row.mrp),
    sell_unit_label: str(row.sell_unit_label),
    sell_unit_dimension: str(row.sell_unit_dimension),
    purchase_unit: str(row.purchase_unit),
    purchase_unit_factor: String(factor),
    line_total_incl_gst: total ? String(total) : '',
    gst_inclusive: true,
    supplier_sku: str(row.supplier_sku),
    unit_cost_hint: exGst || undefined,
  }
}

/** One key per leaf, whether the line holds a sub-variant's parent variant or not. */
export const poLeafKey = (productId: string, variantId?: string | null, subVariantId?: string | null) =>
  `${productId}:${subVariantId || variantId || ''}`

/** A row of the PO search packed into its suggestion's id: suggestPoLineItems writes it, readPoSuggestion reads it. */
export const poSuggestionId = (r: {
  product_id: string
  variant_id: string | null
  sub_variant_id?: string | null
  gst_percentage: number | string
  hsn_code: string | null
  mrp: number | string | null
  sell_unit_dimension?: string | null
  sell_unit_label?: string | null
  sell_price?: number | string | null
}) =>
  [r.product_id, r.variant_id, r.sub_variant_id, r.gst_percentage, r.hsn_code, r.mrp, r.sell_unit_dimension, r.sell_price, r.sell_unit_label]
    .map(str)
    .join('|')

export function readPoSuggestion(id: string) {
  const [product_id, variant_id = '', sub_variant_id = '', gst = '', hsn_code = '', mrp = '', sell_unit_dimension = '', sell_price = '', ...label] = id.split('|')
  return {
    product_id,
    variant_id,
    sub_variant_id,
    tax_rate: gstRateValue(num(gst)),
    hsn_code,
    mrp: num(mrp),
    sell_unit_dimension,
    sell_price: num(sell_price) || null,
    sell_unit_label: label.join('|'),
  }
}

type Priced = {
  quantity: string
  purchase_unit_factor: string
  tax_rate: string
  line_total_incl_gst: string
  gst_inclusive: boolean
  unit_cost_hint?: number
  /** The total was typed, so it no longer follows the supplier's price. */
  total_touched?: boolean
}

/** The line re-priced from the supplier's price after its quantity, pack size or GST rate changes. */
export function repriceLine<T extends Priced>(r: T): T {
  if (!r.unit_cost_hint || r.total_touched) return r
  const total = lineTotal(r.unit_cost_hint, r.quantity, r.purchase_unit_factor, r.tax_rate)
  return { ...r, gst_inclusive: true, line_total_incl_gst: total ? String(total) : '' }
}

/** The day the goods should arrive: the order date (today when blank) plus the lead time. */
export function expectedDate(orderDate: string, leadDays: number, today = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const base = /^\d{4}-\d{2}-\d{2}$/.test(orderDate)
    ? orderDate
    : `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`
  return new Date(Date.parse(`${base}T00:00:00Z`) + leadDays * 86400000).toISOString().slice(0, 10)
}
