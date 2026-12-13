import { queryMany } from '@jeffi/tenancy'
import type { InvoiceOrderItem } from './invoice-pdf'

/** The order's services / warranty lines (order_item_addons), oldest first. */
export function loadAddonRows(orderId: string): Promise<any[]> {
  return queryMany('SELECT * FROM order_item_addons WHERE order_id = $1 ORDER BY created_at', [orderId])
}

/** Each goods line followed by the services / warranty bought with it, as their own invoice lines. */
export function withAddonLines(goods: Array<InvoiceOrderItem & { id?: string }>, addons: any[]): InvoiceOrderItem[] {
  const out: InvoiceOrderItem[] = []
  for (const { id, ...g } of goods) {
    out.push(g)
    for (const a of addons.filter(x => id != null && String(x.order_item_id) === String(id))) {
      const months = Number(a.duration_months) || 0
      const cover = a.kind === 'warranty' && months
        ? ` (${months % 12 === 0 ? `${months / 12} yr` : `${months} mo`} ${a.cover_type === 'guarantee' ? 'guarantee' : 'warranty'})`
        : ''
      out.push({
        product_name: `${a.name}${cover} - ${g.product_name}`,
        hsn_code: a.hsn_code || null,
        gst_rate: parseFloat(a.gst_rate || '0'),
        quantity: parseFloat(a.quantity),
        unit_price: parseFloat(a.unit_price),
        total_price: parseFloat(a.total_price),
        discount_amount: 0,
        mrp: null,
        sold_unit_factor: null,
        taxable_amount: parseFloat(a.taxable_amount || '0'),
        cgst_amount: parseFloat(a.cgst_amount || '0'),
        sgst_amount: parseFloat(a.sgst_amount || '0'),
        igst_amount: parseFloat(a.igst_amount || '0'),
        buy_mode: 'unit',
        buy_unit: null,
        is_digital: false,
        is_addon: true,
      })
    }
  }
  return out
}
