// Works out an order's tax from its own rows and writes it onto them: the store apps and the document service both change
// orders, and call this last. What was worked out stays on the order, so its papers don't depend on the rates of the day.
import { roundMoney, type StoreRegion } from '@jeffi/i18n'
import { orderAddressJoinSql } from './order-address'
import { TAX_RATES_SQL, lessBusiness, taxRateFromRow, workOutTax, type TaxLine } from './simple-tax'

export type TaxDb = { query(sql: string, params?: any[]): Promise<{ rows: any[] }> }

export interface OrderTaxColumns {
  tax_amount: number
  taxable_amount: number
  total_amount: number
  tax_lines: TaxLine[]
  prices_include_tax: boolean
}

// An invoice staff typed is taxed at home, like a counter sale, whichever country its address names.
const ORDER_SQL = `SELECT o.subtotal, o.discount_amount, o.business_discount_amount, o.shipping_amount, o.cod_fee_amount, o.addons_amount,
    o.total_amount, o.currency, o.tax_lines, CASE WHEN o.source = 'offline' THEN NULL ELSE a.country_code END AS country, a.state
  FROM orders o ${orderAddressJoinSql('a', 'o')}
 WHERE o.id = $1`

const ITEMS_SQL = `SELECT oi.id, oi.total_price, p.tax_class, COALESCE(d.discount_pct, 0) AS business_pct
  FROM order_items oi
  JOIN orders o ON o.id = oi.order_id
  LEFT JOIN products p ON p.id = oi.product_id
  LEFT JOIN business_discounts d ON d.user_id = o.user_id AND d.category_id = p.category_id
 WHERE oi.order_id = $1 ORDER BY oi.id`

const n = (v: unknown) => Number(v) || 0

/**
 * The last step of the transaction that wrote or changed an order, before its payment is recorded: where prices leave the
 * tax out, the total rises by it. Answers the order's new columns, or null when the store charges no tax of its own.
 * `changed`: the order was there before, so one taxed while the store still charged tax is worked out again too.
 */
export async function taxOrderRows(
  db: TaxDb,
  orderId: string,
  region: Pick<StoreRegion, 'country' | 'taxRegime' | 'isIndia' | 'pricesIncludeTax'>,
  changed = false
): Promise<OrderTaxColumns | null> {
  const charges = region.taxRegime === 'simple'
  if (region.isIndia || (!charges && !changed)) return null
  const o = (await db.query(ORDER_SQL, [orderId])).rows[0]
  if (!o || (!charges && !o.tax_lines)) return null
  const items = (await db.query(ITEMS_SQL, [orderId])).rows
  const extras = (await db.query(`SELECT id, total_price FROM order_item_addons WHERE order_id = $1 ORDER BY id`, [orderId])).rows
  const rates = (await db.query(TAX_RATES_SQL)).rows.map(taxRateFromRow)
  const money = (v: number) => roundMoney(v, o.currency)
  const included = region.pricesIncludeTax !== false

  // The business discount falls on the categories it is agreed for, the coupon on every line.
  const amounts = lessBusiness(items.map(i => n(i.total_price)), items.map(i => n(i.business_pct)), n(o.business_discount_amount), o.currency)
  const tax = workOutTax({
    parts: [
      ...items.map((i, k) => ({ amount: amounts[k], taxClass: i.tax_class })),
      ...extras.map(e => ({ amount: n(e.total_price), taxClass: 'standard' })),
    ],
    discount: n(o.discount_amount),
    shipping: n(o.shipping_amount) + n(o.cod_fee_amount),
    rates,
    to: { country: o.country || region.country, region: o.state },
    home: region.country,
    pricesIncludeTax: included,
    currency: o.currency,
  })

  for (const [k, row] of [...items, ...extras].entries()) {
    const p = tax.parts[k]
    await db.query(
      `UPDATE ${k < items.length ? 'order_items' : 'order_item_addons'} SET gst_rate = $2, taxable_amount = $3, tax_amount = $4 WHERE id = $1`,
      [row.id, p.rate, p.taxable, p.tax]
    )
  }
  const goods = n(o.subtotal) - n(o.discount_amount) - n(o.business_discount_amount) + n(o.shipping_amount) + n(o.cod_fee_amount)
  const total = included ? n(o.total_amount) : money(Math.max(0, goods) + n(o.addons_amount) + tax.added)
  await db.query(
    `UPDATE orders SET tax_amount = $2, taxable_amount = $3, total_amount = $4, tax_lines = $5::jsonb, prices_include_tax = $6 WHERE id = $1`,
    [orderId, tax.total, tax.taxable, total, JSON.stringify(tax.lines), included]
  )
  return { tax_amount: tax.total, taxable_amount: tax.taxable, total_amount: total, tax_lines: tax.lines, prices_include_tax: included }
}

// Neither names a country, and nothing is delivered: the store's own rates, in the quotation's state or the store's.
const PAPERS = {
  cash_sales: {
    head: `SELECT currency, tax_lines, (SELECT value FROM site_settings WHERE key = 'business_state') AS state FROM cash_sales WHERE id = $1`,
    lines: `SELECT i.id, i.total_price AS amount, p.tax_class FROM cash_sale_items i LEFT JOIN products p ON p.id = i.product_id
      WHERE i.sale_id = $1 ORDER BY i.id`,
  },
  quotations: {
    head: `SELECT currency, tax_lines, consignee_state AS state FROM quotations WHERE id = $1`,
    lines: `SELECT i.id, i.amount, p.tax_class FROM quotation_items i LEFT JOIN products p ON p.id = i.product_id
      WHERE i.quotation_id = $1 ORDER BY i.position, i.id`,
  },
} as const

/** taxOrderRows for a counter sale or a quotation, once its lines are saved. */
export async function taxPaperRows(
  db: TaxDb,
  paper: keyof typeof PAPERS,
  id: string,
  region: Pick<StoreRegion, 'country' | 'taxRegime' | 'isIndia' | 'pricesIncludeTax'>
): Promise<OrderTaxColumns | null> {
  const charges = region.taxRegime === 'simple'
  // A quotation can be changed after its store stopped charging the tax; a sale can't.
  if (region.isIndia || (!charges && paper === 'cash_sales')) return null
  const head = (await db.query(PAPERS[paper].head, [id])).rows[0]
  if (!head || (!charges && !head.tax_lines)) return null
  const lines = (await db.query(PAPERS[paper].lines, [id])).rows
  const included = region.pricesIncludeTax !== false
  const tax = workOutTax({
    parts: lines.map(l => ({ amount: n(l.amount), taxClass: l.tax_class })),
    rates: (await db.query(TAX_RATES_SQL)).rows.map(taxRateFromRow),
    to: { country: region.country, region: head.state },
    home: region.country,
    pricesIncludeTax: included,
    currency: head.currency,
  })
  const out: OrderTaxColumns = {
    tax_amount: tax.total,
    taxable_amount: tax.taxable,
    total_amount: roundMoney(lines.reduce((s, l) => s + n(l.amount), 0) + tax.added, head.currency),
    tax_lines: tax.lines,
    prices_include_tax: included,
  }
  const saved = [id, out.total_amount, JSON.stringify(tax.lines), included]
  if (paper === 'quotations') {
    await db.query(`UPDATE quotations SET total_amount = $2, tax_lines = $3::jsonb, prices_include_tax = $4 WHERE id = $1`, saved)
    return out
  }
  for (const [k, line] of lines.entries()) {
    const p = tax.parts[k]
    await db.query(`UPDATE cash_sale_items SET gst_rate = $2, taxable_amount = $3, tax_amount = $4 WHERE id = $1`, [line.id, p.rate ?? 0, p.taxable, p.tax])
  }
  await db.query(
    `UPDATE cash_sales SET total_amount = $2, tax_lines = $3::jsonb, prices_include_tax = $4, tax_amount = $5, taxable_amount = $6 WHERE id = $1`,
    [...saved, tax.total, tax.taxable]
  )
  return out
}
