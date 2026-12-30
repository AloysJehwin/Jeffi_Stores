import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { docServiceFetch } from '@/lib/documents/proxy'
import type { SessionRow } from '../sessions'
import { updateInsight } from './insights'
import { unitInForce } from '@jeffi/api-contracts/src/selling-units'

// A DRAFT quotation for staff to review and send, built through document-service. Rate, GST, HSN and unit are the
// catalog's; the customer's words never set a price.

export interface QuoteAdmin {
  adminId: string
  role: string
  scopes?: string[] | null
}

export interface QuoteItemInput {
  productId: string
  variantId?: string | null
  qty: number
}

export class QuoteDraftError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message)
    this.name = 'QuoteDraftError'
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** Ex-GST rate per piece: the catalog's ex-GST price, else its selling price taken back out of GST. */
export function exGstRate(price: number, priceExGst: number | null, gstRate: number): number {
  if (priceExGst != null && Number.isFinite(priceExGst) && priceExGst > 0) return round2(priceExGst)
  return round2(price / (1 + gstRate / 100))
}

/** What the catalogue says of these products, as lines of a quotation; one that is gone throws a 404. */
export async function catalogueLines(items: QuoteItemInput[]) {
  const productIds = [...new Set(items.map(i => i.productId))]
  const products = await queryMany<any>(
    `SELECT p.id::text, p.name, p.base_price::text AS price, p.price_ex_gst::text AS price_ex_gst, COALESCE(p.gst_percentage, 18)::text AS gst, p.hsn_code,
            p.net_quantity_unit
       FROM products p WHERE p.id = ANY($1::uuid[]) AND p.is_active = TRUE`,
    [productIds]
  )
  const unitRows = await queryMany<any>(
    `SELECT product_id::text, variant_id::text, sub_variant_id::text, unit, factor::text AS factor, dimension, is_base
       FROM product_units WHERE product_id = ANY($1::uuid[])`,
    [productIds]
  )
  const variantIds = items.map(i => i.variantId).filter((v): v is string => !!v)
  const variants = variantIds.length
    ? await queryMany<any>(
        `SELECT pv.id::text, pv.product_id::text, pv.variant_name, pv.price::text, pv.price_ex_gst::text, pv.unit FROM product_variants pv WHERE pv.id = ANY($1::uuid[]) AND pv.is_active = TRUE`,
        [variantIds]
      )
    : []

  return items.map(it => {
    const p = products.find(x => x.id === it.productId)
    if (!p) throw new QuoteDraftError('A product in this list is no longer in the catalogue.', 404)
    const v = it.variantId ? variants.find(x => x.id === it.variantId && x.product_id === p.id) : null
    if (it.variantId && !v) throw new QuoteDraftError('A variant in this list is no longer in the catalogue.', 404)
    const gst = Number(p.gst)
    const price = Number(v?.price ?? p.price)
    // The default unit of the line's set in force; the rate stays per piece and document-service scales by its factor.
    const u = unitInForce(unitRows.filter(r => r.product_id === p.id), v?.id ?? null, null)
    return {
      description: v ? `${p.name} - ${v.variant_name}` : p.name,
      quantity: Number(it.qty),
      rate: exGstRate(price, numOrNull(v ? v.price_ex_gst : p.price_ex_gst), gst),
      hsn_code: p.hsn_code ?? null,
      gst_rate: gst,
      unit: (u?.unit || v?.unit || p.net_quantity_unit || 'PCS').toString().toUpperCase().slice(0, 20),
      ...(u && Number(u.factor) > 0 ? { buy_unit: u.unit, sell_unit_factor: Number(u.factor), sell_unit_dimension: u.dimension || 'count' } : {}),
      product_id: p.id,
      variant_id: v?.id ?? null,
      variant_name: v?.variant_name ?? null,
    }
  })
}

/** Stores a new draft through document-service, which numbers and taxes it. */
export async function storeDraft(admin: QuoteAdmin, body: Record<string, unknown>): Promise<{ quotationId: string; number: string }> {
  const res = await docServiceFetch('/admin/quotations', { adminId: admin.adminId, role: admin.role, scopes: admin.scopes ?? [] }, { method: 'POST', body })
  const json: any = await res.json().catch(() => ({}))
  if (!res.ok || !json?.quotation?.id) throw new QuoteDraftError(typeof json?.error === 'string' ? json.error : 'The quotation could not be created.', res.status === 403 ? 403 : 502)
  return { quotationId: String(json.quotation.id), number: String(json.quotation.quote_number ?? '') }
}

export async function draftQuotation(input: { session: SessionRow; admin: QuoteAdmin; items: QuoteItemInput[]; insightId?: string | null }): Promise<{ quotationId: string; number: string; editUrl: string }> {
  const { session, admin } = input
  const items = input.items.filter(i => i.productId && Number(i.qty) > 0)
  if (!items.length) throw new QuoteDraftError('Pick at least one product for the quotation.')
  const lines = await catalogueLines(items)
  const c = await customerContact(session)
  const { quotationId, number } = await storeDraft(admin, {
    consignee_name: c.name || 'Customer',
    consignee_phone: c.phone,
    ...(c.email ? { consignee_email: c.email } : {}),
    items: lines,
  })
  if (input.insightId) await updateInsight(input.insightId, { entity: { type: 'quotation', id: quotationId } }).catch(() => null)
  return { quotationId, number, editUrl: `/admin/quotations/${quotationId}` }
}

const numOrNull = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

async function customerContact(s: SessionRow): Promise<{ name: string; phone: string | null; email: string | null }> {
  const u = s.user_id
    ? await queryOne<{ first_name: string | null; last_name: string | null; email: string | null; phone: string | null }>(`SELECT first_name, last_name, email, phone FROM users WHERE id = $1`, [s.user_id]).catch(() => null)
    : null
  const name = [u?.first_name, u?.last_name].filter(Boolean).join(' ').trim() || s.contact_name || ''
  const digits = String(u?.phone || s.contact_phone || '').replace(/\D/g, '').slice(-10)
  return { name, phone: digits.length === 10 ? digits : null, email: u?.email || s.contact_email || null }
}
