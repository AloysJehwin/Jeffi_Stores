import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { addonLineName, loadOrderAddons } from '@/lib/catalog/product-addons'
import type { PackingSlipItem, PackingSlipOrder } from '@/lib/documents/packing-slip-pdf'

type Sums = Pick<PackingSlipOrder, 'cod_fee_amount' | 'business_discount_amount' | 'currency' | 'tax_lines' | 'prices_include_tax'>

/** The order with what its lines alone don't say: each paid service as a line (whoever packs has to do it), the
 *  cash-on-delivery fee, a business buyer's discount and a tax that comes on top. Without them the slip doesn't add up
 *  to its total. */
export async function withSlipExtras(order: PackingSlipOrder): Promise<PackingSlipOrder> {
  const [sums, services] = await Promise.all([
    queryOne<Sums>(
      `SELECT cod_fee_amount::float8 AS cod_fee_amount, business_discount_amount::float8 AS business_discount_amount, currency,
              tax_lines, prices_include_tax
         FROM orders WHERE id = $1`,
      [order.id]
    ),
    loadOrderAddons(order.id),
  ])
  const lines = services.map(
    (a): PackingSlipItem => ({
      product_name: addonLineName(a, [a.product_name, a.variant_name].filter(Boolean).join(' - ')),
      quantity: a.quantity,
      unit_price: a.unit_price,
      total_price: a.total_price,
      hsn_code: a.hsn_code,
      gst_rate: a.gst_rate,
      taxable_amount: a.taxable_amount,
      is_service: true,
    })
  )
  return { ...sums, ...order, items: [...order.items, ...lines] }
}
