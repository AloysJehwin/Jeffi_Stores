import { lineDiscounts } from '@/lib/orders/discount-share'
import { moneyCurrency, roundStoreMoney } from '@/lib/orders/store-money'
import { exGstCost } from '@/lib/purchasing/prefill'

// What one order earned, by the rule Finance and the dashboards use: sales without tax (the lines less their share of
// the order's discounts, plus the delivery charge), less the cost of the goods, less what was refunded, with the cost of
// goods back in stock taken off again. A piece costs what its own receipt says, else the product's buying price, else
// its preferred (or cheapest) supplier's price, which is an estimate. Every cost is per piece and without tax; 0 means
// nobody typed one. Pure; the figures come from profit-queries.ts.

type Num = number | string | null | undefined

export interface ProfitOrder {
  status: string
  payment_status: string
  currency: string | null
  store_currency: string | null
  total_amount: Num
  tax_amount: Num
  discount_amount: Num
  business_discount_amount: Num
  shipping_amount: Num
  cod_fee_amount: Num
  prices_include_tax: boolean | null
  /** The order's tax counts the delivery charge too (a tax of the store's own, or an export). */
  tax_on_delivery: boolean
  /** Counts as a sale in Finance (SOLD in finance/money-back.ts). */
  sold: boolean
  /** Sent out again for nothing (FREE_REPLACEMENT). */
  replacement: boolean
  /** Its lines carry their cost in Finance: paid, or the stock ledger shows what it took. */
  costed: boolean
  /** Went back to the customer, tax included. */
  refunded: Num
  courier_bill?: Num
}

export interface ProfitLineRow {
  id: string
  product_id: string | null
  variant_id: string | null
  sub_variant_id: string | null
  product_name: string
  quantity: Num
  unit: string | null
  pieces: Num
  total_price: Num
  taxable_amount: Num
  tax_amount: Num
  business_pct?: Num
  addons_total?: Num
  addons_taxable?: Num
  addons_tax?: Num
  buying_price: Num
  /** False: the buying price is the product's or the option's above, not this option's or sub-option's own. */
  own_price?: boolean
  /** The store makes it itself: nothing was paid for it, and there is no supplier. */
  made_by_us?: boolean
  gst_percentage: Num
}

type Grain = Pick<ProfitLineRow, 'product_id' | 'variant_id' | 'sub_variant_id'>

/** Pieces with a serial number or a batch, and the receipt they came in with. Without a `line_id` they are the product's. */
export interface TraceRow extends Grain {
  line_id: string | null
  /** Null: the line's pieces, shared between its rows. */
  pieces: Num
  serial_number: string | null
  batch: string | null
  expiry_date: string | null
  grn_id: string | null
  grn_number: string | null
  po_id: string | null
  po_number: string | null
  supplier_id: string | null
  supplier_name: string | null
  /** Per piece, without tax, as every receipt is saved. */
  unit_cost: Num
  currency: string | null
}

/** What the order took from stock and what came back, per product or option. */
export interface LedgerRow extends Grain {
  sold: Num
  back: Num
}

export interface SupplierRow {
  line_id: string
  supplier_id: string
  supplier_name: string
  /** Per piece, with tax when `gst_inclusive`. */
  unit_cost: Num
  currency: string | null
  gst_inclusive: boolean | null
  is_preferred: boolean
  list_price?: Num
  discount_pct?: Num
  /** Its price is for the very option or sub-option sold. */
  own?: boolean
}

export interface ProfitInput {
  order: ProfitOrder
  lines: ProfitLineRow[]
  traces: TraceRow[]
  ledger: LedgerRow[]
  suppliers: SupplierRow[]
}

/** `own`: made by the store, so it cost nothing to buy. */
export type CostFrom = 'receipt' | 'price' | 'supplier' | 'own'

export interface CostPart {
  pieces: number
  unitCost: number | null
  from: CostFrom | null
  batch: string | null
  serials: string[]
  supplier: { id: string; name: string } | null
  receipt: { number: string; poId: string | null; poNumber: string | null } | null
}

export interface SupplierOption {
  id: string
  name: string
  /** Per piece without tax; null: no price yet. */
  unitCost: number | null
  currency: string
  /** Priced in another currency than the order, so nothing is worked out with it. */
  otherCurrency: boolean
  /** Its catalogue price per piece and the discount on it, where that is how it is priced. */
  listPrice: number | null
  discountPct: number | null
  preferred: boolean
  best: boolean
  profit: number | null
  margin: number | null
}

export interface ProfitLine {
  id: string
  name: string
  productId: string | null
  quantity: number
  unit: string | null
  pieces: number
  /** Its price on the order, what was taken off, and the tax inside the rest; what is left is `sales`. */
  charged: number
  discount: number
  tax: number
  sales: number
  cost: number | null
  profit: number | null
  margin: number | null
  parts: CostPart[]
  /** For pieces no receipt is known of: everyone the product can be bought from. */
  suppliers: SupplierOption[]
}

export type ProfitState = 'earned' | 'expected' | 'refunded' | 'replacement' | 'cancelled' | 'returned'
export type ProfitBasis = CostFrom | 'mixed'

export interface OrderProfit {
  state: ProfitState
  currency: string
  /** Null when nothing was earned, or no line has a cost. */
  totals: { sales: number; cost: number; profit: number; margin: number | null } | null
  basis: ProfitBasis | null
  /** A supplier's price stands in for a buying price somewhere. */
  estimate: boolean
  lineCount: number
  costedLines: number
  delivery: number
  refunded: number
  costBack: number
  courierBill: number | null
  lines: ProfitLine[]
}

const EPS = 0.0005
const num = (v: Num) => Number(v) || 0
/** A price per piece, to a hundredth of a paisa; null when none is typed. */
const perPiece = (v: Num) => (num(v) > 0 ? Math.round(num(v) * 10000) / 10000 : null)
const grain = (g: Grain) => `${g.product_id}:${g.variant_id ?? ''}:${g.sub_variant_id ?? ''}`
const code = (c: string | null | undefined, or?: string) => moneyCurrency(c?.trim() ? c : or)

/** Profit over sales; none without both, and never rounded up to all of it. All of it where the goods were `free`. */
const marginOf = (sales: number, cost: number, free = false) =>
  sales > 0 && cost > 0 ? Math.min((sales - cost) / sales, 0.999) : sales > 0 && free ? 1 : null

/** The part of an amount with tax in it that is not tax, as its line was taxed; a line with no tax saved holds none. */
function withoutTax(total: Num, taxable: Num, tax: Num): number {
  if (num(tax) <= 0) return 1
  if (num(taxable) > 0) return num(taxable) / (num(taxable) + num(tax))
  return num(total) > 0 ? Math.max(0, num(total) - num(tax)) / num(total) : 1
}

function stateOf(o: ProfitOrder): ProfitState {
  if (o.sold) return o.replacement ? 'replacement' : num(o.refunded) > 0 && num(o.refunded) >= num(o.total_amount) - 0.01 ? 'refunded' : 'earned'
  return o.status === 'cancelled' || o.status === 'returned' ? o.status : 'expected'
}

/** Each line's sales without tax, and the delivery charge's; together what the order was charged, less its tax. */
function salesOf(o: ProfitOrder, lines: ProfitLineRow[], money: (n: number) => number) {
  const onTop = o.prices_include_tax === false
  const off = lineDiscounts(o, lines)
  const charged = lines.map(l => {
    const goods = Math.max(0, num(l.total_price) - (off.get(l.id) ?? 0))
    const net = goods * (onTop ? 1 : withoutTax(l.total_price, l.taxable_amount, l.tax_amount))
    const extras = num(l.addons_total) * (onTop ? 1 : withoutTax(l.addons_total, l.addons_taxable, l.addons_tax))
    return { gross: goods + num(l.addons_total), net: net + extras }
  })
  const freight = num(o.shipping_amount) + num(o.cod_fee_amount)
  const gross = charged.reduce((s, c) => s + c.gross, 0)
  // Lines keep their full price on a free replacement, or where a discount is on the total alone: the total counts.
  const paid = Math.max(0, num(o.total_amount) - freight)
  const share = gross > paid + 1 ? paid / gross : 1
  const sales = charged.map(c => money(c.net * share))
  const steps = lines.map((l, i) => {
    const full = money(num(l.total_price) + num(l.addons_total))
    const discount = money(full - charged[i].gross * share)
    return { charged: full, discount, tax: onTop ? 0 : money(full - discount - sales[i]) }
  })
  const goods = sales.reduce((s, n) => s + n, 0)
  const delivery = o.tax_on_delivery ? Math.min(freight, Math.max(0, num(o.total_amount) - num(o.tax_amount) - goods)) : freight
  return { sales, steps, delivery: money(num(o.total_amount) > 0 ? delivery : 0) }
}

/** Takes what an order change put back off the rows it was sold from. A batch sold out loses its id, so its lot tells. */
function netTraces(traces: TraceRow[]): TraceRow[] {
  const key = (t: TraceRow) => `${grain(t)}|${t.serial_number ?? ''}|${t.batch ?? ''}|${t.expiry_date ?? ''}`
  const over = new Map<string, number>()
  for (const t of traces) if (t.pieces != null && num(t.pieces) < 0) over.set(key(t), (over.get(key(t)) ?? 0) - num(t.pieces))
  return traces.flatMap(t => {
    if (t.pieces == null) return [t]
    const less = Math.min(over.get(key(t)) ?? 0, Math.max(0, num(t.pieces)))
    if (less) over.set(key(t), (over.get(key(t)) ?? 0) - less)
    return num(t.pieces) - less > EPS ? [{ ...t, pieces: num(t.pieces) - less }] : []
  })
}

/** The traced pieces of each line, never more than it has. */
function tracesByLine(lines: ProfitLineRow[], traces: TraceRow[]): Map<string, { row: TraceRow; pieces: number }[]> {
  const out = new Map(lines.map(l => [l.id, [] as { row: TraceRow; pieces: number }[]]))
  const left = new Map(lines.map(l => [l.id, num(l.pieces)]))
  const put = (line: ProfitLineRow, row: TraceRow, want: number) => {
    const take = Math.min(want, left.get(line.id) ?? 0)
    if (take <= EPS) return 0
    out.get(line.id)!.push({ row, pieces: take })
    left.set(line.id, (left.get(line.id) ?? 0) - take)
    return take
  }
  const net = netTraces(traces)
  for (const line of lines) {
    const own = net.filter(t => t.line_id === line.id)
    const shared = own.filter(t => t.pieces == null).length
    for (const t of own) put(line, t, t.pieces == null ? num(line.pieces) / shared : num(t.pieces))
  }
  for (const t of net.filter(t => !t.line_id)) {
    let rest = num(t.pieces)
    for (const line of lines) if (rest > EPS && grain(line) === grain(t)) rest -= put(line, t, rest)
  }
  return out
}

/** One row per receipt, batch and price, with the serial numbers it covers. */
function mergeParts(parts: CostPart[]): CostPart[] {
  const out = new Map<string, CostPart>()
  for (const p of parts) {
    const key = [p.from, p.unitCost, p.batch, p.supplier?.id, p.receipt?.number, p.receipt?.poId].join('|')
    const same = out.get(key)
    if (same) {
      same.pieces += p.pieces
      same.serials.push(...p.serials)
    } else out.set(key, { ...p, serials: [...p.serials] })
  }
  return [...out.values()].map(p => ({ ...p, pieces: Math.round(p.pieces * 1000) / 1000 }))
}

export function orderProfit({ order, lines: rows, traces, ledger, suppliers }: ProfitInput): OrderProfit {
  const currency = code(order.currency)
  const store = code(order.store_currency, currency)
  const money = (n: number) => roundStoreMoney(n, currency)
  const state = stateOf(order)
  const { sales, steps, delivery } = salesOf(order, rows, money)
  const traced = tracesByLine(rows, traces)

  const lines = rows.map((l, i): ProfitLine => {
    const pieces = num(l.pieces)
    const options = suppliers
      .filter(s => s.line_id === l.id && !l.made_by_us)
      .map(s => ({ row: s, other: code(s.currency, store) !== currency, unit: perPiece(exGstCost(s.unit_cost, s.gst_inclusive, l.gst_percentage)) }))
      .sort((a, b) => Number(a.other) - Number(b.other) || (a.unit ?? Infinity) - (b.unit ?? Infinity) || a.row.supplier_name.localeCompare(b.row.supplier_name))
    const usable = options.filter(s => s.unit && !s.other)
    const lead = (of: typeof usable) => of.find(s => s.row.is_preferred) ?? of[0]
    // A supplier's price for this very option says more than a buying price taken from the product above it.
    const ownSupplier = l.own_price === false ? lead(usable.filter(s => s.row.own)) : undefined
    const likely = ownSupplier ?? lead(usable)
    // A buying price is in the store's currency of today.
    const price = store === currency ? perPiece(l.buying_price) : null
    const priced = (by: (typeof usable)[number] | undefined): Pick<CostPart, 'unitCost' | 'from' | 'supplier'> =>
      l.made_by_us
        ? { unitCost: 0, from: 'own', supplier: null }
        : price && !ownSupplier
          ? { unitCost: price, from: 'price', supplier: null }
          : by
            ? { unitCost: by.unit, from: 'supplier', supplier: { id: by.row.supplier_id, name: by.row.supplier_name } }
            : { unitCost: null, from: null, supplier: null }

    const known = (traced.get(l.id) ?? []).map(({ row, pieces: taken }): CostPart => {
      const paid = code(row.currency, store) === currency ? perPiece(row.unit_cost) : null
      const bought = row.supplier_id ? { id: row.supplier_id, name: row.supplier_name ?? '' } : null
      const instead = priced(usable.find(s => s.row.supplier_id === row.supplier_id) ?? likely)
      return {
        ...(paid ? { unitCost: paid, from: 'receipt' as const, supplier: bought } : { ...instead, supplier: bought ?? instead.supplier }),
        pieces: taken,
        batch: row.batch,
        serials: row.serial_number ? [row.serial_number] : [],
        receipt: row.grn_number ? { number: row.grn_number, poId: row.po_id, poNumber: row.po_number } : null,
      }
    })
    const rest = pieces - known.reduce((s, p) => s + p.pieces, 0)
    const parts = mergeParts(rest > EPS ? [...known, { ...priced(likely), pieces: rest, batch: null, serials: [], receipt: null }] : known)

    const costOf = (of: CostPart[]) => of.reduce((s, p) => s + p.pieces * (p.unitCost ?? 0), 0)
    const cost = parts.length && parts.every(p => p.unitCost != null) ? money(costOf(parts)) : null
    const exact = parts.filter(p => p.from === 'receipt')
    const open = pieces - exact.reduce((s, p) => s + p.pieces, 0)
    const best = usable.length > 1 ? usable[0] : null
    const free = parts.every(p => p.from === 'own')
    return {
      id: l.id,
      name: l.product_name,
      productId: l.product_id,
      quantity: num(l.quantity),
      unit: l.unit,
      pieces,
      ...steps[i],
      sales: sales[i],
      cost,
      profit: cost == null ? null : money(sales[i] - cost),
      margin: cost == null ? null : marginOf(sales[i], cost, free),
      parts,
      suppliers: open > EPS
        ? options.map((s): SupplierOption => {
            const would = s.unit && !s.other ? money(costOf(exact) + open * s.unit) : null
            return {
              id: s.row.supplier_id,
              name: s.row.supplier_name,
              unitCost: s.unit,
              currency: code(s.row.currency, store),
              otherCurrency: s.other,
              listPrice: perPiece(s.row.list_price),
              discountPct: perPiece(s.row.list_price) ? num(s.row.discount_pct) : null,
              preferred: s.row.is_preferred,
              best: s === best,
              profit: would == null ? null : money(sales[i] - would),
              margin: would == null ? null : marginOf(sales[i], would),
            }
          })
        : [],
    }
  })

  const counted = lines.filter(l => l.cost != null)
  const from = new Set(counted.flatMap(l => l.parts.map(p => p.from)))
  // What the store makes itself adds no cost, so it is named only where there is nothing else.
  const bought = [...from].filter(f => f !== 'own')
  const nothing = state === 'cancelled' || state === 'returned'
  const goods = counted.reduce((s, l) => s + l.sales, 0) + delivery
  const cost = counted.reduce((s, l) => s + (l.cost ?? 0), 0)
  // As Finance takes them off: the refund by its share of the total, returned goods by their share of what was taken.
  const backShare = num(order.total_amount) > 0 ? Math.min(1, num(order.refunded) / num(order.total_amount)) : 0
  const refunded = money(goods * (state === 'refunded' ? 1 : backShare))
  const share = new Map(ledger.map(r => [grain(r), num(r.sold) > 0 ? Math.min(1, Math.max(0, num(r.back)) / num(r.sold)) : 0]))
  const costBack = money(rows.reduce((s, l, i) => s + (lines[i].cost ?? 0) * (order.sold && !order.costed ? 1 : (share.get(grain(l)) ?? 0)), 0))
  const total = { sales: money(goods - refunded), cost: money(cost - costBack) }

  return {
    state,
    currency,
    totals: nothing || !counted.length ? null : { ...total, profit: money(total.sales - total.cost), margin: marginOf(total.sales, total.cost, counted.every(l => l.cost === 0)) },
    basis: bought.length > 1 ? 'mixed' : (bought[0] ?? [...from][0] ?? null),
    estimate: from.has('supplier'),
    lineCount: lines.length,
    costedLines: counted.length,
    delivery,
    refunded,
    costBack,
    courierBill: num(order.courier_bill) || null,
    lines,
  }
}

/** What a reader of money but not of suppliers may see: the figures, without who sold the goods or on which receipt. */
export const withoutSuppliers = (p: OrderProfit): OrderProfit => ({
  ...p,
  lines: p.lines.map(l => ({ ...l, suppliers: [], parts: l.parts.map(part => ({ ...part, supplier: null, receipt: null })) })),
})
