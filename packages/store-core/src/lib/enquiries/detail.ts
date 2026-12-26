import { hasScope } from '@/lib/auth/scopes'
import { queryMany, queryOne } from '@/lib/shared/db'
import { ADMIN_NAME } from '@/lib/tasks/sql'
import type { EnquiryKind, EnquiryStatus } from './sources'

// One enquiry with what stands around it. Orders, the account and the quotation only for a viewer who may read them.

export interface EnquiryViewer {
  role: string
  scopes: string[]
}

export interface OtherEnquiry {
  id: string
  source: string
  received_at: string
  product_name: string | null
  category_name: string | null
  status: EnquiryStatus
}

export interface BuyerOrder {
  id: string
  order_number: string
  created_at: string
  status: string
  total: number
}

export interface EnquiryDetail {
  id: string
  source: string
  external_id: string
  via: 'push' | 'pull'
  kind: EnquiryKind
  received_at: string
  buyer_name: string | null
  buyer_company: string | null
  buyer_phone: string | null
  buyer_phone_alt: string | null
  buyer_email: string | null
  buyer_email_alt: string | null
  buyer_address: string | null
  buyer_city: string | null
  buyer_state: string | null
  buyer_pincode: string | null
  buyer_country: string | null
  do_not_call: boolean
  product_name: string | null
  category_name: string | null
  quantity: string | null
  subject: string | null
  message: string | null
  call_seconds: number | null
  status: EnquiryStatus
  assigned_to: string | null
  assigned_name: string | null
  replied_at: string | null
  note: string | null
  raw: Record<string, unknown>
  product: { id: string; variantId: string | null; name: string; sku: string | null; image: string | null; active: boolean } | null
  /** `name` is null when the viewer may not read customers. */
  customer: { id: string; name: string | null; email: string | null; orders: number | null } | null
  /** `number` is null when the viewer may not read quotations. */
  quotation: { id: string; number: string | null; status: string | null } | null
  /** The order its quotation became. */
  order: { id: string; number: string } | null
  others: OtherEnquiry[]
  /** Null: no matched customer, or the viewer may not read orders. */
  orders: BuyerOrder[] | null
}

const OTHERS = 10
const ORDERS = 5

type Row = Omit<EnquiryDetail, 'product' | 'customer' | 'quotation' | 'order' | 'others' | 'orders'> & {
  phone_key: string | null
  product_id: string | null
  variant_id: string | null
  p_name: string | null
  p_sku: string | null
  p_image: string | null
  p_active: boolean | null
  user_id: string | null
  c_name: string | null
  c_email: string | null
  quotation_id: string | null
  quote_number: string | null
  quote_status: string | null
  order_id: string | null
  order_number: string | null
}

const load = (id: string) =>
  queryOne<Row>(
    `SELECT e.id::text AS id, e.source, e.external_id, e.via, e.kind, e.received_at, e.buyer_name, e.buyer_company, e.buyer_phone, e.buyer_phone_alt,
            e.buyer_email, e.buyer_email_alt, e.buyer_address, e.buyer_city, e.buyer_state, e.buyer_pincode, e.buyer_country, e.do_not_call,
            e.product_name, e.category_name, e.quantity, e.subject, e.message, e.call_seconds, e.status, e.assigned_to::text AS assigned_to,
            ${ADMIN_NAME('e.assigned_to')} AS assigned_name, e.replied_at, e.note, e.raw, e.phone_key,
            e.product_id::text AS product_id, e.variant_id::text AS variant_id, concat_ws(' - ', p.name, NULLIF(v.variant_name, '')) AS p_name,
            COALESCE(v.sku, p.sku) AS p_sku, p.is_active AS p_active,
            (SELECT COALESCE(pi.thumbnail_url, pi.image_url) FROM product_images pi WHERE pi.product_id = p.id
              ORDER BY pi.is_primary DESC, pi.display_order NULLS LAST LIMIT 1) AS p_image,
            e.user_id::text AS user_id, NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '') AS c_name, u.email AS c_email,
            e.quotation_id::text AS quotation_id, q.quote_number, q.status AS quote_status, o.id::text AS order_id, o.order_number
       FROM channel_enquiries e
       LEFT JOIN products p ON p.id = e.product_id
       LEFT JOIN product_variants v ON v.id = e.variant_id
       LEFT JOIN users u ON u.id = e.user_id
       LEFT JOIN quotations q ON q.id = e.quotation_id
       LEFT JOIN orders o ON o.id = q.converted_order_id
      WHERE e.id = $1::uuid`,
    [id]
  )

/** The enquiry as this viewer may see it; null when there is none. */
export async function enquiryDetail(id: string, viewer: EnquiryViewer): Promise<EnquiryDetail | null> {
  const r = await load(id)
  if (!r) return null
  const may = (scope: string) => hasScope(viewer.role, viewer.scopes, scope)
  const seeOrders = !!r.user_id && may('orders:read')
  const seeCustomers = may('customers:read')
  const [others, orders, count] = await Promise.all([
    // The same person: phone, mail or account.
    queryMany<OtherEnquiry>(
      `SELECT id::text AS id, source, received_at, product_name, category_name, status FROM channel_enquiries
        WHERE id <> $1::uuid AND (($2::text IS NOT NULL AND phone_key = $2::text) OR ($3::text IS NOT NULL AND lower(buyer_email) = $3::text)
          OR ($4::uuid IS NOT NULL AND user_id = $4::uuid))
        ORDER BY received_at DESC LIMIT ${OTHERS}`,
      [id, r.phone_key, r.buyer_email?.toLowerCase() ?? null, r.user_id]
    ),
    seeOrders
      ? queryMany<BuyerOrder>(
          `SELECT id::text AS id, order_number, created_at, status, total_amount::float AS total FROM orders WHERE user_id = $1::uuid ORDER BY created_at DESC LIMIT ${ORDERS}`,
          [r.user_id]
        )
      : null,
    seeOrders ? queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM orders WHERE user_id = $1::uuid`, [r.user_id]) : null,
  ])
  const { phone_key: _key, product_id, variant_id, p_name, p_sku, p_image, p_active, user_id, c_name, c_email, quotation_id, quote_number, quote_status, order_id, order_number, ...e } = r
  return {
    ...e,
    product: product_id ? { id: product_id, variantId: variant_id, name: p_name ?? '', sku: p_sku, image: p_image, active: p_active === true } : null,
    customer: user_id ? { id: user_id, name: seeCustomers ? (c_name ?? c_email ?? '') : null, email: seeCustomers ? c_email : null, orders: count?.n ?? null } : null,
    quotation: quotation_id ? { id: quotation_id, number: may('quotations:read') ? quote_number : null, status: may('quotations:read') ? quote_status : null } : null,
    order: order_id && order_number && may('orders:read') ? { id: order_id, number: order_number } : null,
    others,
    orders,
  }
}
