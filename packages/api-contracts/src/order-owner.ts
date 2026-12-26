// Whose order it is, in SQL for the store apps and the document service.

/**
 * An order a signed-in customer has: their account's, or one made out to both their mail address and their phone (staff
 * typed it, or they ordered without an account). A business order made out to them shows in the portal only, and there
 * their mail address is enough: one made from a quotation request had no account until December 2026, and its phone is
 * often another or none. Never the phone alone, never a draft. "My Orders", an order's page and all that page offers ask
 * this, so an order that is listed opens. `o` names the orders table, `user` the parameter with the account's id.
 */
export const ownOrderSql = (o: string, user: string, portal: boolean) => {
  // Subqueries of their own, so that the indexes on user_id and customer_email serve the list.
  const me = (what: string) => `(SELECT ${what} FROM users me WHERE me.id = ${user})`
  const toBoth = `(${o}.customer_email, ${o}.customer_phone) = ${me("NULLIF(me.email, ''), NULLIF(me.phone, '')")}`
  const typed = portal
    ? `${toBoth} OR (${o}.source = 'business' AND ${o}.customer_email = ${me("NULLIF(me.email, '')")})`
    : `(${o}.source IS DISTINCT FROM 'business' AND ${toBoth})`
  return `(${o}.status <> 'draft' AND (${o}.user_id = ${user} OR ${typed}))`
}

// Phones are stored with and without their country's code.
const digits = (phone: string) => `NULLIF(right(regexp_replace(COALESCE(${phone}, ''), '\\D', '', 'g'), 10), '')`

/**
 * $1 an order staff type, $2 the account they picked for it or null, $3 and $4 the mail address and phone it is made out to;
 * an edit asks this before it writes those. The order belongs to the account picked, else the one it has, as long as it
 * carries that account's mail address or phone or the edit leaves its customer alone; else to the one it names with both.
 */
export const TYPED_ORDER_ACCOUNT = `UPDATE orders o SET user_id = (
    SELECT u.id FROM users u
     WHERE (u.id = COALESCE($2::uuid, o.user_id) AND (u.email = NULLIF($3::text, '') OR ${digits('u.phone')} = ${digits('$4::text')}
             OR ($2::uuid IS NULL AND (NULLIF(o.customer_email, ''), ${digits('o.customer_phone')}) IS NOT DISTINCT FROM (NULLIF($3::text, ''), ${digits('$4::text')}))))
        OR (u.email = NULLIF($3::text, '') AND u.phone = NULLIF($4::text, '') AND u.is_guest IS NOT TRUE AND u.deleted_at IS NULL AND u.merged_to_user_id IS NULL)
     ORDER BY (u.id = COALESCE($2::uuid, o.user_id)) DESC NULLS LAST, u.user_type = 'business', u.created_at LIMIT 1)
  WHERE o.id = $1 AND o.source = 'offline'`
