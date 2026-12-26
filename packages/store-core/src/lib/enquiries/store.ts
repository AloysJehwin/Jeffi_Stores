import { queryMany } from '@/lib/shared/db'
import { matchCustomer, matchProduct, type ProductMatch } from './match'
import { tellStaff, type FreshEnquiry } from './notify'
import { isRow, phoneKey, safeText, type IncomingEnquiry } from './parse'
import type { EnquirySource } from './sources'

// An enquiry is stored first, once per source and number, whether it came by push or by pull. Matching it with a customer
// and a product and telling the staff come after, so that a slow lookup never keeps a sender waiting or loses one.

/** JSON that Postgres takes. */
export function jsonForDb(value: unknown): string {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return safeText(v)
    if (v instanceof Date) return v.toISOString()
    if (Array.isArray(v)) return v.map(walk)
    return isRow(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [safeText(k), walk(x)])) : v
  }
  return JSON.stringify(walk(value))
}

/** Stores what came in and answers the ids of the new ones; what is there already stays as the staff left it, and one
 *  they deleted stays away. One older than the connection is quiet: it raises no bell and waits for nobody. */
export async function storeEnquiries(source: EnquirySource, items: IncomingEnquiry[], via: 'push' | 'pull'): Promise<string[]> {
  if (!items.length) return []
  const rows = await queryMany<{ id: string }>(
    `INSERT INTO channel_enquiries (source, external_id, via, kind, received_at, quiet, buyer_name, buyer_company, buyer_phone,
        buyer_phone_alt, phone_key, buyer_email, buyer_email_alt, buyer_address, buyer_city, buyer_state, buyer_pincode, buyer_country,
        do_not_call, product_name, category_name, quantity, subject, message, call_seconds, raw)
     SELECT $1::text, e."externalId", $2::text, e.kind, e."receivedAt", COALESCE(e."receivedAt" < s.connected_at, false), e."buyerName", e."buyerCompany",
            e."buyerPhone", e."buyerPhoneAlt", e."phoneKey", e."buyerEmail", e."buyerEmailAlt", e."buyerAddress", e."buyerCity", e."buyerState",
            e."buyerPincode", e."buyerCountry", COALESCE(e."doNotCall", false), e."productName", e."categoryName", e.quantity, e.subject, e.message,
            e."callSeconds", COALESCE(e.raw, '{}'::jsonb)
       FROM jsonb_to_recordset($3::jsonb) AS e("externalId" text, kind text, "receivedAt" timestamptz, "buyerName" text, "buyerCompany" text,
            "buyerPhone" text, "buyerPhoneAlt" text, "phoneKey" text, "buyerEmail" text, "buyerEmailAlt" text, "buyerAddress" text, "buyerCity" text,
            "buyerState" text, "buyerPincode" text, "buyerCountry" text, "doNotCall" boolean, "productName" text, "categoryName" text, quantity text,
            subject text, message text, "callSeconds" int, raw jsonb)
       LEFT JOIN channel_enquiry_sources s ON s.source = $1::text
      WHERE NOT EXISTS (SELECT 1 FROM channel_enquiries_deleted d WHERE d.source = $1::text AND d.external_id = e."externalId")
     ON CONFLICT (source, external_id) DO NOTHING
     RETURNING id::text AS id`,
    [source, via, jsonForDb(items.map(e => ({ ...e, phoneKey: phoneKey(e.buyerPhone) ?? phoneKey(e.buyerPhoneAlt) })))]
  )
  return rows.map(r => r.id)
}

interface Unprocessed extends FreshEnquiry {
  quiet: boolean
  status: string
  buyer_email: string | null
  buyer_email_alt: string | null
  buyer_phone: string | null
  buyer_phone_alt: string | null
}

const COLUMNS = `id::text AS id, source, kind, quiet, status, received_at, product_name, category_name, quantity, buyer_city, buyer_state,
  buyer_email, buyer_email_alt, buyer_phone, buyer_phone_alt`

async function customerOf(e: Unprocessed): Promise<string | null> {
  return (
    (await matchCustomer({ email: e.buyer_email, phone: e.buyer_phone })) ??
    (e.buyer_email_alt || e.buyer_phone_alt ? matchCustomer({ email: e.buyer_email_alt, phone: e.buyer_phone_alt }) : null)
  )
}

const RUN_MS = 100_000

/** Matches stored enquiries and tells the staff of the new ones, each once. Without ids: those a stopped process left behind. */
export async function processEnquiries(ids: string[] | null, runMs = RUN_MS): Promise<number> {
  if (ids && !ids.length) return 0
  const rows = ids
    ? await queryMany<Unprocessed>(`SELECT ${COLUMNS} FROM channel_enquiries WHERE id = ANY($1::uuid[]) AND processed_at IS NULL ORDER BY quiet, received_at DESC`, [ids])
    : await queryMany<Unprocessed>(
        `SELECT ${COLUMNS} FROM channel_enquiries WHERE processed_at IS NULL AND created_at < now() - interval '2 minutes' ORDER BY quiet, received_at DESC LIMIT 2000`
      )
  const products = new Map<string, ProductMatch | null>()
  const until = Date.now() + runMs
  const fresh: FreshEnquiry[] = []
  let done = 0
  for (const e of rows) {
    if (Date.now() > until) break
    const asked = e.product_name?.toLowerCase() ?? ''
    if (asked && !products.has(asked)) products.set(asked, await matchProduct(asked).catch(() => null))
    const product = products.get(asked) ?? null
    const customer = await customerOf(e).catch(() => null)
    // What somebody chose by hand in the meantime stays.
    const mine = await queryMany<{ id: string }>(
      `UPDATE channel_enquiries SET product_id = COALESCE(product_id, $2::uuid), variant_id = CASE WHEN product_id IS NULL THEN $3::uuid ELSE variant_id END,
              user_id = COALESCE(user_id, $4::uuid), processed_at = now()
        WHERE id = $1::uuid AND processed_at IS NULL RETURNING id::text AS id`,
      [e.id, product?.productId ?? null, product?.variantId ?? null, customer]
    )
    if (!mine.length) continue
    done++
    if (!e.quiet && e.status === 'new') fresh.push(e)
  }
  await tellStaff(fresh)
  return done
}
