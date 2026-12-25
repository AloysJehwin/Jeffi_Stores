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
