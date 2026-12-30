// The address an order was placed with. Checkout keeps a copy on the order, because the shopper may edit or delete the row
// of the address book later. Old and staff-made orders have only the row, marketplace orders only a copy with the town.
// Whatever speaks about an order reads its address through here, never by joining `addresses` itself.
import { countryInfo, type StoreRegion } from '@jeffi/i18n'

type Side = 'shipping' | 'billing'

/** The address as JSON, null when there is none: all of the copy or all of the row. `o` is the alias of `orders`. */
export const orderAddressSql = (o: string, side: Side = 'shipping') =>
  `COALESCE(NULLIF(${o}.${side}_address_snapshot, '{}'::jsonb), (SELECT to_jsonb(adr) FROM addresses adr WHERE adr.id = ${o}.${side}_address_id))`

/** The same as a join, with the columns of `addresses` under `alias`: orderAddressJoinSql('sa', 'o') gives sa.city. */
export const orderAddressJoinSql = (alias: string, o: string, side: Side = 'shipping') =>
  `LEFT JOIN LATERAL (
      SELECT k.j->>'full_name' AS full_name, k.j->>'phone' AS phone, k.j->>'address_line1' AS address_line1,
             k.j->>'address_line2' AS address_line2, k.j->>'landmark' AS landmark, k.j->>'city' AS city, k.j->>'state' AS state,
             k.j->>'state_code' AS state_code, COALESCE(k.j->>'postal_code', k.j->>'pincode') AS postal_code,
             k.j->>'country' AS country, k.j->>'country_code' AS country_code
        FROM (SELECT ${orderAddressSql(o, side)} AS j) k
    ) ${alias} ON TRUE`

export interface TypedAddress {
  name: string
  line1?: string | null
  line2?: string | null
  city?: string | null
  state?: string | null
  postalCode?: string | null
  /** Written only when given. */
  phone?: string | null
  /** Written only when given (typedCountry). */
  country?: [name: string, code: string] | null
}

/** The country staff chose for an address, as it is saved: its name and code. Null in an Indian store, which asks for none. */
export const typedCountry = (region: Pick<StoreRegion, 'isIndia'>, code?: string | null): [name: string, code: string] | null =>
  region.isIndia || !code ? null : [countryInfo(code)?.english ?? code, code]

type Client = { query: (sql: string, params?: any[]) => Promise<any> }

/** Staff type an order's address anew. The copy takes it where there is one (a shop's order, the correction of an
 *  invoice), and the billing copy too while both say the same. The address book is written only for an offline invoice's
 *  own row, never for one of a shopper. */
export async function writeOrderAddress(client: Client, orderId: string, a: TypedAddress): Promise<void> {
  const values = [a.name, a.line1 || '', a.line2 || null, a.city || '', a.state || '', a.postalCode || '', orderId, a.phone ?? null, ...(a.country ?? [null, null])]
  const kept = await client.query(
    `UPDATE orders o
        SET shipping_address_snapshot = n.j,
            billing_address_snapshot = CASE WHEN ${orderAddressSql('o', 'billing')} IS NOT DISTINCT FROM ${orderAddressSql('o')}
                                            THEN n.j ELSE o.billing_address_snapshot END
       FROM (SELECT x.id, COALESCE(${orderAddressSql('x')}, '{}'::jsonb) || jsonb_build_object('full_name', $1::text, 'address_line1', $2::text,
                    'address_line2', $3::text, 'city', $4::text, 'state', $5::text, 'postal_code', $6::text)
                    || CASE WHEN $8::text IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('phone', $8::text) END || ${COUNTRY} AS j
               FROM orders x WHERE x.id = $7) n
      WHERE o.id = n.id AND ${KEEPS_COPIES}`,
    values
  )
  if (kept?.rowCount) return
  await client.query(
    `UPDATE addresses SET
      full_name = $1, address_line1 = $2, address_line2 = $3,
      city = $4, state = $5, postal_code = $6, phone = COALESCE($8, phone),
      country = COALESCE($9, country), country_code = COALESCE($10, country_code)
    WHERE user_id IS NULL AND id = (SELECT shipping_address_id FROM orders WHERE id = $7)`,
    values
  )
}

/** The chosen country, $9 its name and $10 its code, as a part of a copy. */
const COUNTRY = `CASE WHEN $10::text IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('country', $9::text, 'country_code', $10::text) END`

/** An order that keeps copies of its addresses (see writeOrderAddress), `o` being the alias of `orders`. */
const KEEPS_COPIES = `(COALESCE(o.shipping_address_snapshot, '{}'::jsonb) <> '{}'::jsonb
             OR EXISTS (SELECT 1 FROM addresses s WHERE s.id = o.shipping_address_id AND s.user_id IS NOT NULL))`

/** Staff type the buyer apart from the consignee, or say (null) that there is none. Where the order keeps copies the
 *  billing copy takes it; an offline invoice gets a billing row of its own, made when it shared the delivery row, and
 *  loses it again with null. Shoppers' rows are never written. */
export async function writeOrderBilling(client: Client, orderId: string, b: TypedAddress | null): Promise<void> {
  if (!b) {
    const kept = await client.query(
      `UPDATE orders o SET billing_address_snapshot = ${orderAddressSql('o')} WHERE o.id = $1 AND ${KEEPS_COPIES}`,
      [orderId]
    )
    if (kept?.rowCount) return
    const moved = await client.query(
      `UPDATE orders o SET billing_address_id = o.shipping_address_id
         FROM (SELECT id, billing_address_id FROM orders WHERE id = $1) p
        WHERE o.id = p.id AND o.billing_address_id IS NOT NULL AND o.billing_address_id IS DISTINCT FROM o.shipping_address_id
        RETURNING p.billing_address_id AS old`,
      [orderId]
    )
    const old = moved?.rows?.[0]?.old
    if (old)
      await client.query(
        `DELETE FROM addresses a WHERE a.id = $1 AND a.user_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.shipping_address_id = a.id OR o.billing_address_id = a.id)`,
        [old]
      )
    return
  }
  const values = [b.name, b.phone ?? null, b.line1 || '', b.line2 || null, b.city || '', b.state || '', b.postalCode || '', orderId, ...(b.country ?? [null, null])]
  const typed = `jsonb_build_object('full_name', $1::text, 'address_line1', $3::text, 'address_line2', $4::text, 'city', $5::text,
                    'state', $6::text, 'postal_code', $7::text)
                 || CASE WHEN $2::text IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('phone', $2::text) END || ${COUNTRY}`
  const kept = await client.query(
    `UPDATE orders o SET billing_address_snapshot = n.j
       FROM (SELECT x.id, CASE WHEN ${orderAddressSql('x', 'billing')} IS DISTINCT FROM ${orderAddressSql('x')}
                                AND ${orderAddressSql('x', 'billing')} IS NOT NULL
                               THEN ${orderAddressSql('x', 'billing')}
                               ELSE jsonb_strip_nulls(jsonb_build_object('country', ${orderAddressSql('x')}->>'country',
                                      'country_code', ${orderAddressSql('x')}->>'country_code')) END || ${typed} AS j
               FROM orders x WHERE x.id = $8) n
      WHERE o.id = n.id AND ${KEEPS_COPIES}`,
    values
  )
  if (kept?.rowCount) return
  const own = await client.query(
    `UPDATE addresses a SET full_name = $1, phone = COALESCE($2, a.phone), address_line1 = $3, address_line2 = $4,
            city = $5, state = $6, postal_code = $7, country = COALESCE($9, a.country), country_code = COALESCE($10, a.country_code)
       FROM orders o
      WHERE o.id = $8 AND a.id = o.billing_address_id AND a.id IS DISTINCT FROM o.shipping_address_id AND a.user_id IS NULL`,
    values
  )
  if (own?.rowCount) return
  await client.query(
    `WITH made AS (
       INSERT INTO addresses (user_id, address_type, full_name, phone, address_line1, address_line2, city, state, postal_code,
                              country, country_code)
       SELECT NULL, 'billing', $1, COALESCE($2, ''), $3, $4, $5, $6, $7, COALESCE($9, s.country), COALESCE($10, s.country_code)
         FROM orders o JOIN addresses s ON s.id = o.shipping_address_id WHERE o.id = $8
       RETURNING id)
     UPDATE orders SET billing_address_id = (SELECT id FROM made) WHERE id = $8 AND EXISTS (SELECT 1 FROM made)`,
    values
  )
}

const BILLING_FIELDS = ['full_name', 'address_line1', 'address_line2', 'city', 'state', 'postal_code'] as const

/** The billing address of a loaded order, or null when it is the delivery address again. The order's row carries both:
 * `billing_address` from orderAddressSql, the delivery address as columns (its phone as `address_phone`). Compared by
 * what they say, because the links to the address book go when the shopper deletes an address there. */
export function separateBilling(order: Record<string, any>): Record<string, any> | null {
  const billing = order.billing_address
  if (!billing) return null
  const same =
    BILLING_FIELDS.every(k => (billing[k] || '') === (order[k] || '')) && (billing.phone || '') === (order.address_phone || '')
  return same ? null : billing
}

/** supplyStateCode's buyer for a loaded order (see separateBilling), with the order's own GSTIN. */
export const orderBillTo = (order: Record<string, any>) => (separateBilling(order) ? { gstin: order.buyer_gstin ?? null } : null)
