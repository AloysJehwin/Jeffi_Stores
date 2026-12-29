// The people behind the addresses campaigns write to: store owners. Our team, merged accounts and accounts without an
// address are never counted as customers.

/** Owner o is a customer of ours. */
export const REAL_OWNER = `o.merged_into IS NULL AND COALESCE(o.email, '') <> '' AND NOT EXISTS (SELECT 1 FROM controller_users cu WHERE lower(cu.email) = lower(o.email))`

/** A number as campaigns write it (+, country code, digits); one typed without a country code is Indian. */
export const e164 = (x: string) => `CASE WHEN ${x} LIKE '+%' THEN '+' || regexp_replace(${x}, '\\D', '', 'g') WHEN ${x} <> '' THEN '+91' || right(regexp_replace(${x}, '\\D', '', 'g'), 10) END`

/** Every address of owner o (setup draft d), written as ecom_campaign_recipients.destination has them. */
export const OWNER_ADDRESSES = `ARRAY[lower(o.email), o.phone, o.whatsapp_opt_in_phone, ${e164(`d.data->'contact'->>'phone'`)}]`
