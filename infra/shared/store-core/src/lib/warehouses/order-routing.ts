import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { suggestWarehouse } from './routing'

// One order's routing picture: assigned, suggested and, per line, who holds it and where it ships from.

export interface OrderRouting {
  orderId: string
  awb: string | null
  assigned: { id: string; code: string; name: string; by: 'auto' | 'manual' | null } | null
  suggested: { id: string; code: string; name: string; lines: number; total: number } | null
  split: boolean
  items: { id: string; name: string; sku: string | null; quantity: number; holders: { id: string; code: string }[]; shipsFrom: { id: string; code: string } | null }[]
}

export async function getOrderRouting(orderId: string): Promise<OrderRouting | null> {
  const o = await queryOne<{ id: string; awb_number: string | null; warehouse_id: string | null; warehouse_assigned_by: 'auto' | 'manual' | null; suggested_warehouse_id: string | null; suggested_warehouse_lines: number | null; routable_lines: number | null }>(
    `SELECT id, awb_number, warehouse_id, warehouse_assigned_by, suggested_warehouse_id, suggested_warehouse_lines, routable_lines FROM orders WHERE id = $1`,
    [orderId]
  )
  if (!o) return null
  const whs = await queryMany<{ id: string; code: string; name: string }>(`SELECT id, code, name FROM warehouses`)
  const wh = (id: string | null) => whs.find(w => w.id === id) ?? null
  const items = await queryMany<{ id: string; product_name: string; product_sku: string | null; quantity: string; warehouse_id: string | null }>(
    `SELECT id, product_name, product_sku, quantity, warehouse_id FROM order_items WHERE order_id = $1 AND is_digital IS NOT TRUE ORDER BY created_at, id`,
    [orderId]
  )
  const r = await suggestWarehouse(orderId)
  const a = wh(o.warehouse_id)
  const s = wh(o.suggested_warehouse_id)
  return {
    orderId,
    awb: o.awb_number,
    assigned: a ? { id: a.id, code: a.code, name: a.name, by: o.warehouse_assigned_by } : null,
    suggested: s ? { id: s.id, code: s.code, name: s.name, lines: o.suggested_warehouse_lines ?? 0, total: o.routable_lines ?? items.length } : null,
    split: items.some(i => i.warehouse_id && i.warehouse_id !== o.warehouse_id),
    items: items.map(i => {
      const own = i.warehouse_id ?? o.warehouse_id
      const from = wh(own)
      return {
        id: i.id,
        name: i.product_name,
        sku: i.product_sku,
        quantity: Number(i.quantity) || 0,
        holders: (r.perItem.find(p => p.orderItemId === i.id)?.warehouseIds ?? []).map(id => wh(id)).filter((w): w is NonNullable<typeof w> => !!w).map(w => ({ id: w.id, code: w.code })),
        shipsFrom: from ? { id: from.id, code: from.code } : null,
      }
    }),
  }
}
