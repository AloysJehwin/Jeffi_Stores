import { hasScope } from '@/lib/auth/scopes'
import { sourceName } from '@/lib/enquiries/sources'
import { EFFECTIVE_PRICE_SQL, PRICE_VARIES_SQL } from '@/lib/queries/shared'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'
import { KIND_SCOPE } from './kinds'
import { TeamHubError, type RecordCard, type RecordHit, type RecordKind, type RecordRef, type TeamViewer } from './types'

// Shared business records. A message stores only { kind, id }; a card is built per viewer from the live row, and a kind
// the viewer has no scope for returns `denied` with no data at all.

export { KIND_SCOPE }

export const RECORD_KINDS = Object.keys(KIND_SCOPE) as [RecordKind, ...RecordKind[]]
export const MAX_RECORDS = 10

const LABELS: Record<RecordKind, string> = {
  order: 'order',
  invoice: 'invoice',
  quotation: 'quotation',
  cash_sale: 'cash sale',
  product: 'product',
  variant: 'product variant',
  customer: 'customer',
  purchase_order: 'purchase order',
  supplier: 'supplier',
  return: 'return',
  replacement: 'replacement',
  shipment: 'shipment',
  task: 'task',
  pickup: 'pickup',
  rfq: 'request for quote',
  enquiry: 'enquiry',
  coupon: 'coupon',
  review: 'review',
  subscription: 'subscription',
  brand: 'brand',
  category: 'category',
}

export const kindLabel = (kind: RecordKind): string => LABELS[kind] ?? 'record'
export const kindArticle = (kind: RecordKind): string => (/^[aeiou]/.test(kindLabel(kind)) ? 'an' : 'a')

export const canRead = (viewer: TeamViewer, kind: RecordKind): boolean => !!KIND_SCOPE[kind] && hasScope(viewer.role, viewer.scopes, KIND_SCOPE[kind])

type Body = Omit<RecordCard, 'kind' | 'id' | 'access'>
export interface Source {
  /** SELECT ... FROM ... (no WHERE); the id column is aliased `id`. */
  select: string
  idCol: string
  /** Compared to the filter entity's primary key when browsing; defaults to `idCol`. */
  browseCol?: string
  /** Fixed filter ANDed to both resolve and search. */
  extra?: string
  /** Boolean SQL over $1, a `%term%` pattern. */
  match: string
  order: string
  map: (r: any) => Body
}

const num = (v: unknown): number | null => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v))
const iso = (v: unknown): string | null => (v ? (v instanceof Date ? v.toISOString() : String(v)) : null)
const orderNo = (n: unknown) => `#${String(n ?? '').replace(/^#/, '')}`

const returnSource = (type: 'refund' | 'replacement', label: string): Source => ({
  select: `SELECT r.id, r.order_id, r.status, r.reason, r.created_at, o.order_number, o.customer_name FROM return_requests r LEFT JOIN orders o ON o.id = r.order_id`,
  idCol: 'r.id',
  extra: `r.type = '${type}'`,
  match: `(o.order_number ILIKE $1 OR o.customer_name ILIKE $1)`,
  order: 'r.created_at DESC',
  map: r => ({ title: `${label} for order ${orderNo(r.order_number)}`, subtitle: r.customer_name ?? r.reason ?? null, status: r.status ?? null, date: iso(r.created_at), href: `/admin/orders/${r.order_id}/view` }),
})

const SOURCES: Record<RecordKind, Source> = {
  order: {
    select: `SELECT o.id, o.order_number, o.customer_name, o.total_amount, o.status, o.created_at FROM orders o`,
    idCol: 'o.id',
    match: `(o.order_number ILIKE $1 OR o.customer_name ILIKE $1 OR o.customer_email ILIKE $1)`,
    order: 'o.created_at DESC',
    map: r => ({ title: `Order ${orderNo(r.order_number)}`, subtitle: r.customer_name ?? null, amount: num(r.total_amount), status: r.status ?? null, date: iso(r.created_at), href: `/admin/orders/${r.id}/view` }),
  },
  invoice: {
    select: `SELECT i.id, i.invoice_number, i.status, i.generated_at, COALESCE(o.customer_name, c.customer_name) AS party, COALESCE(o.total_amount, c.total_amount) AS amount
               FROM invoices i LEFT JOIN orders o ON o.id = i.order_id LEFT JOIN cash_sales c ON c.id = i.sale_id`,
    idCol: 'i.id',
    // The invoices filter entity is a UNION of orders and cash sales, keyed by their ids.
    browseCol: 'COALESCE(i.order_id, i.sale_id)',
    match: `(i.invoice_number ILIKE $1 OR o.customer_name ILIKE $1 OR c.customer_name ILIKE $1)`,
    order: 'i.generated_at DESC NULLS LAST',
    map: r => ({ title: `Invoice ${r.invoice_number ?? '(draft)'}`, subtitle: r.party ?? null, amount: num(r.amount), status: r.status ?? null, date: iso(r.generated_at), href: `/admin/invoices/${r.id}/view` }),
  },
  quotation: {
    select: `SELECT q.id, q.quote_number, q.buyer_name, q.consignee_name, q.total_amount, q.status, q.quote_date FROM quotations q`,
    idCol: 'q.id',
    match: `(q.quote_number ILIKE $1 OR q.buyer_name ILIKE $1 OR q.consignee_name ILIKE $1)`,
    order: 'q.quote_date DESC NULLS LAST',
    map: r => ({ title: `Quotation ${r.quote_number ?? '(draft)'}`, subtitle: r.buyer_name || r.consignee_name || null, amount: num(r.total_amount), status: r.status ?? null, date: iso(r.quote_date), href: `/admin/quotations/${r.id}/view` }),
  },
  cash_sale: {
    select: `SELECT c.id, c.sale_number, c.invoice_number, c.customer_name, c.total_amount, c.status, c.payment_status, c.created_at FROM cash_sales c`,
    idCol: 'c.id',
    match: `(c.sale_number ILIKE $1 OR c.invoice_number ILIKE $1 OR c.customer_name ILIKE $1)`,
    order: 'c.created_at DESC',
    map: r => ({ title: `Cash sale ${r.sale_number ?? r.invoice_number ?? '(draft)'}`, subtitle: r.customer_name ?? null, amount: num(r.total_amount), status: r.payment_status ?? r.status ?? null, date: iso(r.created_at), href: `/admin/cash-sale/${r.id}/view` }),
  },
  product: {
    select: `SELECT p.id, p.name, p.sku, (SELECT COALESCE(pi.thumbnail_url, pi.image_url) FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.display_order NULLS LAST LIMIT 1) AS image_url, ${EFFECTIVE_PRICE_SQL} AS price, ${PRICE_VARIES_SQL} AS varies, p.inventory_quantity, p.is_active FROM products p`,
    idCol: 'p.id',
    match: `(p.name ILIKE $1 OR p.sku ILIKE $1)`,
    order: 'p.name',
    map: r => ({ title: r.name, subtitle: r.sku ?? null, image: r.image_url ?? null, price: num(r.price), from: r.varies === true, stock: num(r.inventory_quantity), status: r.is_active === false ? 'inactive' : null, href: `/admin/products/${r.id}/view` }),
  },
  variant: {
    select: `SELECT v.id, v.product_id, v.variant_name, v.sku, v.price, v.inventory_quantity, p.name AS product_name, (SELECT COALESCE(pi.thumbnail_url, pi.image_url) FROM product_images pi WHERE pi.product_id = v.product_id ORDER BY pi.is_primary DESC, pi.display_order NULLS LAST LIMIT 1) AS image_url FROM product_variants v JOIN products p ON p.id = v.product_id`,
    idCol: 'v.id',
    match: `(p.name ILIKE $1 OR v.variant_name ILIKE $1 OR v.sku ILIKE $1)`,
    order: 'p.name, v.variant_name',
    map: r => ({ title: r.variant_name ? `${r.product_name} - ${r.variant_name}` : r.product_name, subtitle: r.sku ?? null, image: r.image_url ?? null, price: num(r.price), stock: num(r.inventory_quantity), status: null, href: `/admin/products/${r.product_id}/view` }),
  },
  customer: {
    select: `SELECT u.id, u.first_name, u.last_name, u.email, u.created_at FROM users u`,
    idCol: 'u.id',
    extra: `u.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM admins ad WHERE ad.user_id = u.id)`,
    match: `(u.email ILIKE $1 OR (COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) ILIKE $1)`,
    order: 'u.created_at DESC',
    map: r => ({ title: [r.first_name, r.last_name].filter(Boolean).join(' ') || r.email || 'Customer', subtitle: r.email ?? null, date: iso(r.created_at), href: `/admin/customers/${r.id}/view` }),
  },
  purchase_order: {
    select: `SELECT po.id, po.po_number, po.status, po.order_date, po.total_amount, s.name AS supplier_name FROM purchase_orders po LEFT JOIN suppliers s ON s.id = po.supplier_id`,
    idCol: 'po.id',
    match: `(po.po_number ILIKE $1 OR s.name ILIKE $1)`,
    order: 'po.order_date DESC NULLS LAST',
    map: r => ({ title: r.po_number ?? 'Purchase order', subtitle: r.supplier_name ?? null, amount: num(r.total_amount), status: r.status ?? null, date: iso(r.order_date), href: `/admin/purchase-orders?po=${r.id}` }),
  },
  supplier: {
    select: `SELECT s.id, s.name, s.contact_name, s.gstin, s.phone, s.is_active FROM suppliers s`,
    idCol: 's.id',
    match: `(s.name ILIKE $1 OR s.contact_name ILIKE $1 OR s.gstin ILIKE $1)`,
    order: 's.name',
    map: r => ({ title: r.name, subtitle: r.contact_name ?? r.gstin ?? null, status: r.is_active === false ? 'inactive' : null, href: `/admin/suppliers/${r.id}/view` }),
  },
  return: returnSource('refund', 'Return'),
  replacement: returnSource('replacement', 'Replacement'),
  shipment: {
    select: `SELECT o.id, o.order_number, o.customer_name, o.awb_number, o.status, o.shipped_at, o.created_at FROM orders o`,
    idCol: 'o.id',
    extra: `o.awb_number IS NOT NULL`,
    match: `(o.awb_number ILIKE $1 OR o.order_number ILIKE $1)`,
    order: 'o.created_at DESC',
    map: r => ({ title: `Shipment ${r.awb_number}`, subtitle: `Order ${orderNo(r.order_number)}`, status: r.status ?? null, date: iso(r.shipped_at ?? r.created_at), href: `/admin/orders/${r.id}/view` }),
  },
  task: {
    select: `SELECT t.id, p.key || '-' || t.number AS key, t.title, t.status, t.priority, t.due_date, u.first_name, u.last_name, u.email FROM tasks t LEFT JOIN task_projects p ON p.id = t.project_id LEFT JOIN users u ON u.id = t.user_id`,
    idCol: 't.id',
    match: `(t.title ILIKE $1 OR p.key || '-' || t.number ILIKE $1 OR u.email ILIKE $1 OR (COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) ILIKE $1)`,
    order: 't.created_at DESC',
    map: r => ({ title: r.key ? `${r.key} ${r.title}` : r.title, subtitle: [r.first_name, r.last_name].filter(Boolean).join(' ') || r.email || null, status: r.status ?? null, date: iso(r.due_date), href: r.key ? `/admin/tasks/${r.key}` : '/admin/tasks' }),
  },
  pickup: {
    select: `SELECT r.id, r.pickup_id, r.pickup_date, r.cancelled_at, r.pickup_status, r.package_count, r.awb_count, w.name AS warehouse_name FROM delhivery_pickup_requests r LEFT JOIN warehouses w ON w.id = r.warehouse_id`,
    idCol: 'r.id',
    match: `(r.pickup_id ILIKE $1 OR w.name ILIKE $1 OR EXISTS (SELECT 1 FROM unnest(r.awbs) a(awb) WHERE a.awb ILIKE $1))`,
    order: 'r.created_at DESC',
    map: r => ({ title: r.pickup_id ? `Pickup ${r.pickup_id}` : 'Pickup request', subtitle: r.warehouse_name ?? null, status: r.cancelled_at ? 'cancelled' : (r.pickup_status ?? null), date: iso(r.pickup_date), href: '/admin/delhivery' }),
  },
  rfq: {
    select: `SELECT r.id, r.rfq_number, r.status, r.created_at, COALESCE((SELECT bp.company_name FROM business_profiles bp WHERE bp.user_id = r.user_id LIMIT 1), NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), u.email) AS party FROM business_rfqs r LEFT JOIN users u ON u.id = r.user_id`,
    idCol: 'r.id',
    match: `(r.rfq_number ILIKE $1 OR u.email ILIKE $1 OR (COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) ILIKE $1 OR EXISTS (SELECT 1 FROM business_profiles bp WHERE bp.user_id = r.user_id AND bp.company_name ILIKE $1))`,
    order: 'r.created_at DESC',
    map: r => ({ title: `RFQ ${r.rfq_number ?? ''}`.trim(), subtitle: r.party ?? null, status: r.status ?? null, date: iso(r.created_at), href: `/admin/business/rfqs/${r.id}/view` }),
  },
  enquiry: {
    select: `SELECT e.id, e.source, e.status, e.received_at, COALESCE(e.product_name, e.category_name) AS product, COALESCE(e.buyer_company, e.buyer_name) AS buyer FROM channel_enquiries e`,
    idCol: 'e.id',
    match: `(e.buyer_name ILIKE $1 OR e.buyer_company ILIKE $1 OR e.buyer_email ILIKE $1 OR e.product_name ILIKE $1)`,
    order: 'e.received_at DESC',
    map: r => ({ title: `${sourceName(r.source)} enquiry${r.product ? `: ${r.product}` : ''}`, subtitle: r.buyer ?? null, status: r.status ?? null, date: iso(r.received_at), href: `/admin/enquiries/${r.id}/view` }),
  },
  coupon: {
    select: `SELECT c.id, c.code, c.description, c.discount_type, c.discount_value, c.created_at,
               CASE WHEN NOT COALESCE(c.is_active, false) THEN 'inactive' WHEN c.valid_until <= NOW() THEN 'expired' ELSE 'active' END AS state FROM coupons c`,
    idCol: 'c.id',
    extra: `c.is_draft = false`,
    match: `(c.code ILIKE $1 OR c.description ILIKE $1)`,
    order: 'c.created_at DESC',
    map: r => ({ title: `Coupon ${r.code}`, subtitle: r.discount_type === 'percentage' ? `${num(r.discount_value) ?? 0}% off` : `${num(r.discount_value) ?? 0} off`, status: r.state ?? null, date: iso(r.created_at), href: `/admin/coupons/${r.id}/view` }),
  },
  review: {
    select: `SELECT pr.id, pr.rating, pr.title, pr.is_approved, pr.created_at, p.name AS product_name,
               NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '') AS reviewer, u.email,
               (SELECT COALESCE(pi.thumbnail_url, pi.image_url) FROM product_images pi WHERE pi.product_id = pr.product_id ORDER BY pi.is_primary DESC, pi.display_order NULLS LAST LIMIT 1) AS image_url
               FROM product_reviews pr LEFT JOIN products p ON p.id = pr.product_id LEFT JOIN users u ON u.id = pr.user_id`,
    idCol: 'pr.id',
    match: `(p.name ILIKE $1 OR pr.title ILIKE $1 OR pr.comment ILIKE $1 OR u.email ILIKE $1 OR (COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) ILIKE $1)`,
    order: 'pr.created_at DESC',
    map: r => ({ title: `${r.product_name ?? 'Review'} - ${r.rating ?? 0} star${Number(r.rating) === 1 ? '' : 's'}`, subtitle: r.reviewer ?? r.email ?? null, image: r.image_url ?? null, status: r.is_approved ? 'approved' : 'pending', date: iso(r.created_at), href: '/admin/reviews' }),
  },
  subscription: {
    select: `SELECT s.id, s.status, s.next_renewal_at, s.created_at, s.unit_price_paise, p.name AS product_name,
               NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '') AS customer, u.email
               FROM subscriptions s LEFT JOIN products p ON p.id = s.product_id LEFT JOIN users u ON u.id = s.user_id`,
    idCol: 's.id',
    match: `(p.name ILIKE $1 OR u.email ILIKE $1 OR (COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) ILIKE $1)`,
    order: 's.created_at DESC',
    map: r => ({ title: r.product_name ? `Subscription - ${r.product_name}` : 'Subscription', subtitle: r.customer ?? r.email ?? null, amount: r.unit_price_paise == null ? null : Number(r.unit_price_paise) / 100, status: r.status ?? null, date: iso(r.next_renewal_at ?? r.created_at), href: `/admin/subscriptions/${r.id}/view` }),
  },
  brand: {
    select: `SELECT b.id, b.name, b.tagline, b.logo_url, b.is_active FROM brands b`,
    idCol: 'b.id',
    extra: `b.is_draft = false`,
    match: `(b.name ILIKE $1 OR b.tagline ILIKE $1)`,
    order: 'b.name',
    map: r => ({ title: r.name, subtitle: r.tagline ?? null, image: r.logo_url ?? null, status: r.is_active === false ? 'inactive' : null, href: `/admin/brands/${r.id}/view` }),
  },
  category: {
    select: `SELECT c.id, c.name, c.image_url, c.is_active, (SELECT pc.name FROM categories pc WHERE pc.id = c.parent_category_id) AS parent_name FROM categories c`,
    idCol: 'c.id',
    extra: `c.is_draft = false`,
    match: `(c.name ILIKE $1 OR c.slug ILIKE $1)`,
    order: 'c.name',
    map: r => ({ title: r.name, subtitle: r.parent_name ?? null, image: r.image_url ?? null, status: r.is_active === false ? 'inactive' : null, href: `/admin/categories/${r.id}/view` }),
  },
}

export const sourceOf = (kind: RecordKind): Source => SOURCES[kind]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isRecordKind(v: unknown): v is RecordKind {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(KIND_SCOPE, v)
}

/** One query per kind. A kind the viewer can't read comes back `denied` and is never queried. */
export async function resolveRecords(viewer: TeamViewer, refs: RecordRef[], s: TeamScope = ADMIN_TEAM_SCOPE): Promise<RecordCard[]> {
  const byKind = new Map<RecordKind, Set<string>>()
  for (const r of refs) {
    if (!isRecordKind(r.kind) || !UUID.test(r.id) || !canRead(viewer, r.kind)) continue
    byKind.set(r.kind, (byKind.get(r.kind) ?? new Set()).add(r.id))
  }
  const found = new Map<string, RecordCard>()
  await Promise.all(
    [...byKind].map(async ([kind, ids]) => {
      const src = SOURCES[kind]
      const rows = await s.db.queryMany<any>(`${src.select} WHERE ${src.idCol} = ANY($1::uuid[])${src.extra ? ` AND ${src.extra}` : ''}`, [[...ids]])
      for (const row of rows) found.set(`${kind}:${row.id}`, { kind, id: row.id, access: 'ok', ...src.map(row) })
    })
  )
  return refs.map(r => {
    if (!isRecordKind(r.kind) || !canRead(viewer, r.kind)) return { kind: r.kind, id: r.id, access: 'denied' as const }
    return found.get(`${r.kind}:${r.id}`) ?? { kind: r.kind, id: r.id, access: 'missing' as const }
  })
}

/** Throws unless the viewer may read every record (403) and each one exists (404). Returns the refs de-duplicated. */
export async function requireReadable(viewer: TeamViewer | undefined, refs: RecordRef[], s: TeamScope = ADMIN_TEAM_SCOPE): Promise<RecordRef[]> {
  const uniq = [...new Map(refs.map(r => [`${r.kind}:${r.id}`, { kind: r.kind, id: r.id }])).values()]
  if (!uniq.length) return []
  if (uniq.length > MAX_RECORDS) throw new TeamHubError(400, `Share up to ${MAX_RECORDS} records at a time`)
  if (!s.records) throw new TeamHubError(400, 'Records can not be shared here')
  if (!viewer || uniq.some(r => !isRecordKind(r.kind) || !canRead(viewer, r.kind))) throw new TeamHubError(403, "You can't share that record")
  const cards = await resolveRecords(viewer, uniq, s)
  if (cards.some(c => c.access === 'denied')) throw new TeamHubError(403, "You can't share that record")
  if (cards.some(c => c.access === 'missing')) throw new TeamHubError(404, 'That record no longer exists')
  return uniq
}

const KIND_WORDS: Record<string, RecordKind> = {
  order: 'order', orders: 'order', ord: 'order',
  invoice: 'invoice', inv: 'invoice',
  quotation: 'quotation', quote: 'quotation', qt: 'quotation',
  cash: 'cash_sale', cashsale: 'cash_sale',
  product: 'product', sku: 'product',
  variant: 'variant',
  customer: 'customer', cust: 'customer',
  po: 'purchase_order',
  supplier: 'supplier',
  return: 'return', refund: 'return',
  replacement: 'replacement',
  shipment: 'shipment', awb: 'shipment',
  task: 'task',
  pickup: 'pickup', pickups: 'pickup',
  rfq: 'rfq', rfqs: 'rfq',
  enquiry: 'enquiry', enquiries: 'enquiry', lead: 'enquiry', leads: 'enquiry',
  coupon: 'coupon', coupons: 'coupon',
  review: 'review', reviews: 'review',
  subscription: 'subscription', sub: 'subscription',
  brand: 'brand', brands: 'brand',
  category: 'category', categories: 'category', cat: 'category',
}

/** "order 1042" -> kind order, term 1042; a bare kind word ("po") lists that kind's latest; anything else is a plain term. */
export function parseSearch(q: string): { kind: RecordKind | null; term: string } {
  const text = q.trim()
  const alone = KIND_WORDS[text.toLowerCase()]
  if (alone) return { kind: alone, term: '' }
  const m = /^([a-z]+)\s+(.+)$/i.exec(text)
  const kind = m ? KIND_WORDS[m[1].toLowerCase()] : undefined
  return kind && m ? { kind, term: m[2].trim() } : { kind: null, term: text }
}

const like = (v: string) => `%${v.replace(/^#/, '').replace(/[\\%_]/g, c => `\\${c}`)}%`

/** At most 20 hits, only kinds the viewer can read. */
export async function searchRecords(viewer: TeamViewer, q: string, kindIn: RecordKind | undefined, s: TeamScope = ADMIN_TEAM_SCOPE): Promise<RecordHit[]> {
  const parsed = parseSearch(q)
  const kind = kindIn ?? parsed.kind
  const term = kindIn ? q.trim() : parsed.term
  if (!term && !kind) return []
  const kinds = (kind ? [kind] : RECORD_KINDS).filter(k => canRead(viewer, k))
  if (!kinds.length) return []
  const per = kind ? 20 : 5
  const lists = await Promise.all(
    kinds.map(async k => {
      const src = SOURCES[k]
      // No term: that kind's latest.
      const where = [term ? src.match : '', src.extra ?? ''].filter(Boolean).join(' AND ') || 'TRUE'
      const rows = await s.db.queryMany<any>(`${src.select} WHERE ${where} ORDER BY ${src.order} LIMIT ${per}`, term ? [like(term)] : [])
      return rows.map((row): RecordHit => {
        const b = src.map(row)
        return { kind: k, id: row.id, title: b.title ?? '', subtitle: b.subtitle ?? null }
      })
    })
  )
  return lists.flat().slice(0, 20)
}
