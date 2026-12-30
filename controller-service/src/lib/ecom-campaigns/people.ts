// The people behind the addresses campaigns write to: store owners. Our team, merged accounts and accounts without an
// address are never counted as customers.

/** Owner o is a customer of ours. */
export const REAL_OWNER = `o.merged_into IS NULL AND COALESCE(o.email, '') <> '' AND NOT EXISTS (SELECT 1 FROM controller_users cu WHERE lower(cu.email) = lower(o.email))`

/** A number as campaigns write it (+, country code, digits); one typed without a country code is Indian, and "NA" is none. */
export const e164 = (x: string) => {
  const digits = `regexp_replace(${x}, '\\D', '', 'g')`
  return `CASE WHEN length(${digits}) >= 8 THEN CASE WHEN ${x} LIKE '+%' THEN '+' || ${digits} ELSE '+91' || right(${digits}, 10) END END`
}

/** Every address of owner o (setup draft d), written as ecom_campaign_recipients.destination has them. */
export const OWNER_ADDRESSES = `ARRAY[lower(o.email), o.phone, o.whatsapp_opt_in_phone, ${e164(`d.data->'contact'->>'phone'`)}]`

/** Contact c's addresses, null where not valid: an import keeps "NA" or "-" as typed, and that is nobody's. */
export const contactAddresses = (c: string) => `ARRAY[CASE WHEN ${c}.email_valid THEN ${c}.email::text END, CASE WHEN ${c}.phone_valid THEN ${c}.phone::text END]`
