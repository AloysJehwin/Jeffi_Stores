import 'server-only'
import { getStateCode, stateNameFromCode } from '@/lib/catalog/gst'
import { getStoreFormatters } from '@/lib/i18n/store-formatters'
import { countryCodeFor, countryNameFor } from '@/lib/shared/address-formats'
import { queryOne } from '@/lib/shared/db'
import { stateFromPincode } from '@/lib/shipping/india-pincode-state'
import { catalogueLines, QuoteDraftError, storeDraft, type QuoteAdmin } from '@/lib/support/wa-ai/quote-draft'
import { TOUCHED } from './change'
import { sourceName } from './sources'

// A draft quotation from an enquiry: the buyer as the site gave him, the product at the shop's price. Staff finish and
// publish it in the usual form; document-service then sets the enquiry to quoted, and to won with the order.

interface QuoteRow {
  source: string
  received_at: Date
  quotation_id: string | null
  quote_number: string | null
  buyer_name: string | null
  buyer_company: string | null
  buyer_phone: string | null
  buyer_email: string | null
  buyer_address: string | null
  buyer_city: string | null
  buyer_state: string | null
  buyer_pincode: string | null
  buyer_country: string | null
  product_name: string | null
  category_name: string | null
  quantity: string | null
  subject: string | null
  product_id: string | null
  variant_id: string | null
  gstin: string | null
}

const load = (id: string) =>
  queryOne<QuoteRow>(
    `SELECT e.source, e.received_at, e.quotation_id::text AS quotation_id, q.quote_number, e.buyer_name, e.buyer_company, e.buyer_phone, e.buyer_email,
            e.buyer_address, e.buyer_city, e.buyer_state, e.buyer_pincode, e.buyer_country, e.product_name, e.category_name, e.quantity, e.subject,
            e.product_id::text AS product_id, e.variant_id::text AS variant_id,
            COALESCE((SELECT NULLIF(btrim(bp.gst_number), '') FROM business_profiles bp WHERE bp.user_id = e.user_id LIMIT 1),
                     (SELECT NULLIF(btrim(cp.gst_number), '') FROM customer_profiles cp WHERE cp.user_id = e.user_id LIMIT 1)) AS gstin
       FROM channel_enquiries e LEFT JOIN quotations q ON q.id = e.quotation_id WHERE e.id = $1::uuid`,
    [id]
  )

/** How many a buyer asks for, from "50", "1,000 Piece" or "10-20 Nos"; one when it says nothing that counts. */
export function piecesAsked(quantity: string | null): number {
  const n = Number(quantity?.match(/\d[\d,]*(?:\.\d+)?/)?.[0].replace(/,/g, ''))
  return n > 0 && n <= 1_000_000 ? n : 1
}

const OLD_NAMES: Record<string, string> = { orissa: 'odisha', pondicherry: 'puducherry', uttaranchal: 'uttarakhand', 'new delhi': 'delhi' }

/** The state as GST names it, from what the site gave, else from the PIN code; as given when it is neither. */
export function stateOf(state: string | null, pincode: string | null): string | null {
  const given = state?.trim().toLowerCase().replace(/\s*&\s*/g, ' and ') ?? ''
  const code = getStateCode(OLD_NAMES[given] ?? given)
  return (code && stateNameFromCode(code)) || stateFromPincode(pincode) || state?.trim() || null
}

const abroad = (country: string | null) => !!country && !/^(in|ind|india)$/i.test(country.trim())

async function lineOf(e: QuoteRow): Promise<Record<string, unknown>> {
  const quantity = piecesAsked(e.quantity)
  if (e.product_id) {
    try {
      return (await catalogueLines([{ productId: e.product_id, variantId: e.variant_id, qty: quantity }]))[0]
    } catch (err) {
      // No longer sold: the buyer's own words stand on the line, and the price is for the staff to fill in.
      if (!(err instanceof QuoteDraftError)) throw err
    }
  }
  return { description: (e.product_name || e.category_name || e.subject || '').slice(0, 300), quantity, rate: 0, gst_rate: 18, unit: 'PCS' }
}

export interface EnquiryQuote {
  quotationId: string
  number: string
  created: boolean
}

/** The quotation of an enquiry, made as a draft when there is none yet. Null: no such enquiry. */
export async function quoteEnquiry(id: string, admin: QuoteAdmin): Promise<EnquiryQuote | null> {
  const e = await load(id)
  if (!e) return null
  if (e.quotation_id) return { quotationId: e.quotation_id, number: e.quote_number ?? '', created: false }
  const foreign = abroad(e.buyer_country)
  const day = (await getStoreFormatters('en')).date(e.received_at, { day: 'numeric', month: 'short', year: 'numeric' })
  const draft = await storeDraft(admin, {
    consignee_name: e.buyer_company || e.buyer_name || e.buyer_phone || 'Customer',
    consignee_addr1: e.buyer_address,
    consignee_addr2: foreign ? [e.buyer_state, countryNameFor(countryCodeFor(e.buyer_country) ?? e.buyer_country ?? '')].filter(Boolean).join(', ') : null,
    consignee_city: e.buyer_city,
    consignee_state: foreign ? null : stateOf(e.buyer_state, e.buyer_pincode),
    consignee_pincode: e.buyer_pincode,
    consignee_phone: e.buyer_phone,
    consignee_email: e.buyer_email,
    consignee_gstin: e.gstin,
    notes: `Your enquiry on ${sourceName(e.source)}, ${day}`,
    items: [await lineOf(e)],
  })
  const mine = await queryOne<{ id: string }>(
    `UPDATE channel_enquiries SET quotation_id = $2::uuid, ${TOUCHED} WHERE id = $1::uuid AND quotation_id IS NULL RETURNING id::text AS id`,
    [id, draft.quotationId]
  )
  if (mine) return { ...draft, created: true }
  // Somebody else made one in the same moment: theirs counts, and this draft can be thrown away.
  const now = await load(id)
  return now?.quotation_id ? { quotationId: now.quotation_id, number: now.quote_number ?? '', created: false } : { ...draft, created: true }
}
