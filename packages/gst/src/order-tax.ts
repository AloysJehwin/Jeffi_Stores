// Works out an order's tax from its own rows and writes it onto them: the store apps and the document service both change
// orders, and call this last. What was worked out stays on the order, so its papers don't depend on the rates of the day.
import { roundMoney, type StoreRegion } from '@jeffi/i18n'
import { TAX_RATES_SQL, spread, taxRateFromRow, workOutTax, type TaxLine } from './simple-tax'

export type TaxDb = { query(sql: string, params?: any[]): Promise<{ rows: any[] }> }

export interface OrderTaxColumns {
  tax_amount: number
  taxable_amount: number
  total_amount: number
  tax_lines: TaxLine[]
  prices_include_tax: boolean
}

const ORDER_SQL = `SELECT o.subtotal, o.discount_amount, o.business_discount_amount, o.shipping_amount, o.cod_fee_amount, o.addons_amount,
    o.total_amount, o.currency, o.tax_lines,
    COALESCE(o.shipping_address_snapshot->>'country_code', a.country_code) AS country,
    COALESCE(o.shipping_address_snapshot->>'state', a.state) AS state
  FROM orders o LEFT JOIN addresses a ON a.id = o.shipping_address_id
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
  const amounts = items.map(i => n(i.total_price))
  const agreed = items.map((i, k) => amounts[k] * n(i.business_pct))
  const business = spread(n(o.business_discount_amount), agreed.some(w => w > 0) ? agreed : amounts, o.currency)
  const tax = workOutTax({
    parts: [
      ...items.map((i, k) => ({ amount: money(amounts[k] - business[k]), taxClass: i.tax_class })),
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
