// The address an order was placed with. Checkout keeps a copy on the order, because the shopper may edit or delete the row
// of the address book later. Old and staff-made orders have only the row, marketplace orders only a copy with the town.
// Whatever speaks about an order reads its address through here, never by joining `addresses` itself.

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
}

type Client = { query: (sql: string, params?: any[]) => Promise<any> }

/** Staff type an order's address anew. The copy takes it where there is one (a shop's order, the correction of an
 *  invoice), and the billing copy too while both say the same. The address book is written only for an offline invoice's
 *  own row, never for one of a shopper. */
export async function writeOrderAddress(client: Client, orderId: string, a: TypedAddress): Promise<void> {
  const values = [a.name, a.line1 || '', a.line2 || null, a.city || '', a.state || '', a.postalCode || '', orderId]
  const kept = await client.query(
    `UPDATE orders o
        SET shipping_address_snapshot = n.j,
            billing_address_snapshot = CASE WHEN ${orderAddressSql('o', 'billing')} IS NOT DISTINCT FROM ${orderAddressSql('o')}
                                            THEN n.j ELSE o.billing_address_snapshot END
       FROM (SELECT x.id, COALESCE(${orderAddressSql('x')}, '{}'::jsonb) || jsonb_build_object('full_name', $1::text, 'address_line1', $2::text,
                    'address_line2', $3::text, 'city', $4::text, 'state', $5::text, 'postal_code', $6::text) AS j
               FROM orders x WHERE x.id = $7) n
      WHERE o.id = n.id
        AND (COALESCE(o.shipping_address_snapshot, '{}'::jsonb) <> '{}'::jsonb
             OR EXISTS (SELECT 1 FROM addresses s WHERE s.id = o.shipping_address_id AND s.user_id IS NOT NULL))`,
    values
  )
  if (kept?.rowCount) return
  await client.query(
    `UPDATE addresses SET
      full_name = $1, address_line1 = $2, address_line2 = $3,
      city = $4, state = $5, postal_code = $6
    WHERE user_id IS NULL AND id = (SELECT shipping_address_id FROM orders WHERE id = $7)`,
    values
  )
}
