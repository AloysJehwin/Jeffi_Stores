import type { PricedInvoiceLine } from './invoice-line-items'

// The lines an invoice already has, when it is changed. A line keeps its row: the buyer's access to a digital title, paid
// services, returns and option changes hang on order_items.id, and are deleted with it (ON DELETE CASCADE).

type Db = { query: (sql: string, params?: any[]) => Promise<any> }

interface Item {
  product_id: string | null
  variant_id: string | null
  sub_variant_id: string | null
  product_name: string
}
export interface SavedLine extends Item {
  id: string
  unit: string | null
}
type TypedLine = Item & { buy_unit: string | null; temp_id: string | null }

/** An order's lines in the order they print, locked. */
export async function savedLines(client: Db, orderId: string): Promise<SavedLine[]> {
  const { rows } = await client.query(
    `SELECT id, product_id, variant_id, sub_variant_id, product_name, COALESCE(buy_unit, sold_unit) AS unit
       FROM order_items WHERE order_id = $1 ORDER BY created_at, id FOR UPDATE`,
    [orderId]
  )
  return rows
}

const sameOption = (a: Item, b: Item) => a.variant_id === b.variant_id && a.sub_variant_id === b.sub_variant_id

/** The same product and option; a custom line goes by its name. */
export const sameItem = (a: Item, b: Item) =>
  a.product_id ? a.product_id === b.product_id && sameOption(a, b) : !b.product_id && a.product_name === b.product_name

const unitOf = (u: string | null) => (u ?? '').toLowerCase()

/**
 * The saved line each typed one is, undefined for a new one. By its id (the form's temp_id) while it is the same product,
 * else by product, option and unit, else by product and option: a page opened earlier, or a draft saved again, has other ids.
 */
export function matchLines(saved: SavedLine[], typed: TypedLine[]): (SavedLine | undefined)[] {
  const left = [...saved]
  const found: (SavedLine | undefined)[] = typed.map(() => undefined)
  const rules: ((s: SavedLine, t: TypedLine) => boolean)[] = [
    (s, t) => s.id === t.temp_id && s.product_id === t.product_id,
    (s, t) => sameItem(s, t) && unitOf(s.unit) === unitOf(t.buy_unit),
    sameItem,
  ]
  for (const rule of rules)
    typed.forEach((t, i) => {
      const at = found[i] ? -1 : left.findIndex(s => rule(s, t))
      if (at >= 0) [found[i]] = left.splice(at, 1)
    })
  return found
}

/** A line staff took out while something the customer has hangs on it. A 409 with the message. */
export class LineInUseError extends Error {}

const IN_USE = {
  title: 'the customer can open it as a digital product. Revoke the access on the order page first.',
  service: 'the customer bought a service or warranty with it. Keep the line, or cancel the invoice and make a new one.',
  returned: 'the customer returned it or asked to. Keep the line.',
  changed: 'its option was changed on the order page. Keep the line, or cancel that change first if it is still open.',
}

/** Deletes lines staff took out, or none of them (LineInUseError). */
export async function dropLines(client: Db, lines: SavedLine[]): Promise<void> {
  if (!lines.length) return
  const ids = lines.map(l => l.id)
  const { rows } = await client.query(
    `SELECT i.product_name,
            EXISTS (SELECT 1 FROM vault_entitlements e WHERE e.order_item_id = i.id AND e.status = 'active') AS title,
            EXISTS (SELECT 1 FROM order_item_addons a WHERE a.order_item_id = i.id) AS service,
            EXISTS (SELECT 1 FROM return_request_items r JOIN return_requests q ON q.id = r.return_request_id
                     WHERE r.order_item_id = i.id AND q.status NOT IN ('rejected', 'cancelled')) AS returned,
            EXISTS (SELECT 1 FROM variant_change_requests v
                     WHERE v.order_item_id = i.id AND v.status NOT IN ('rejected', 'cancelled')) AS changed
       FROM order_items i WHERE i.id = ANY($1::uuid[]) ORDER BY i.created_at, i.id`,
    [ids]
  )
  for (const row of rows) {
    const why = (Object.keys(IN_USE) as (keyof typeof IN_USE)[]).find(k => row[k])
    if (why) throw new LineInUseError(`“${row.product_name}” can’t be taken off the invoice: ${IN_USE[why]}`)
  }
  await client.query(`DELETE FROM order_items WHERE id = ANY($1::uuid[])`, [ids])
}

const CELLS = `product_id, product_name, product_sku, variant_id, sub_variant_id, variant_name, sub_variant_name,
  hsn_code, gst_rate, quantity, buy_unit, sold_unit, sold_unit_factor, base_quantity, unit_price, mrp, discount_pct,
  discount_amount, total_price, taxable_amount, cgst_amount, sgst_amount, igst_amount, tax_amount`
const VALUES = `$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25`

/** Writes the typed lines onto the invoice: those it has keep their row, new ones are added, those left out go. */
export async function writeLines(client: Db, orderId: string, typed: PricedInvoiceLine[]) {
  const saved = await savedLines(client, orderId)
  const rows = matchLines(saved, typed)
  await dropLines(client, saved.filter(s => !rows.includes(s)))

  const written: { product_id: string | null; variant_id: string | null; order_item_id: string }[] = []
  // Lines print by created_at: behind a new line, or one out of its place, the rest is stamped anew.
  let last = -1
  let stamp = false
  for (const [i, item] of typed.entries()) {
    const row = rows[i]
    const cells = [
      item.product_id,
      item.product_name,
      item.product_sku,
      item.variant_id,
      item.sub_variant_id,
      item.variant_name,
      item.sub_variant_name ?? null,
      item.hsn_code,
      item.gst_rate,
      item.quantity,
      item.buy_unit,
      item.sold_unit,
      item.sold_unit_factor ?? null,
      item.base_quantity ?? null,
      item.unit_price,
      item.mrp,
      item.discount_pct,
      item.discount_amount,
      item.total_price,
      item.taxable_amount,
      item.cgst_amount,
      item.sgst_amount,
      item.igst_amount,
      item.tax_amount,
    ]
    let id = row?.id
    if (row) {
      const at = saved.indexOf(row)
      stamp ||= at < last
      last = at
      await client.query(
        `UPDATE order_items SET (${CELLS}) = (${VALUES}),
                created_at = CASE WHEN $26::boolean THEN clock_timestamp() ELSE created_at END
          WHERE id = $1`,
        [row.id, ...cells, stamp]
      )
      // The batch and the parcel were the other option's.
      if (!sameOption(row, item))
        await client.query(
          `UPDATE order_items SET batch_id = NULL, weight_grams = NULL, package_type = NULL, length_cm = NULL, breadth_cm = NULL, height_cm = NULL WHERE id = $1`,
          [row.id]
        )
    } else {
      stamp = true
      id = (await client.query(`INSERT INTO order_items (order_id, ${CELLS}) VALUES ($1,${VALUES}) RETURNING id`, [orderId, ...cells])).rows[0].id
    }
    written.push({ product_id: item.product_id, variant_id: item.variant_id ?? null, order_item_id: id! })
  }
  return written
}
