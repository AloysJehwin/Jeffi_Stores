import { escapeLike, type FieldKeys, type FieldSql, type FilterEntity } from '@jeffi/list-filters'
import { ENQUIRY_SOURCES, WAITING_HOURS } from '@/lib/enquiries/sources'
import { ENQUIRY_FIELDS, ENQUIRY_KIND_OPTIONS, ENQUIRY_STATUS_OPTIONS } from '../fields/enquiries'
import { col, localTime, worded } from './shared'
import { changedBy, lc } from './columns'

// Enquiries of IndiaMART, TradeIndia and JustDial (channel_enquiries e).

type EnquiryKey = FieldKeys<typeof ENQUIRY_FIELDS>

/** Nobody has touched it for a day. One older than the connection waits for nobody. */
export const ENQUIRY_WAITING = `e.status = 'new' AND NOT e.quiet AND e.received_at < now() - interval '${WAITING_HOURS} hours'`
/** The matched product, else what the buyer named. */
export const ENQUIRY_PRODUCT = `COALESCE((SELECT p.name FROM products p WHERE p.id = e.product_id), e.product_name, e.category_name)`
const STAFF = { from: 'admins a JOIN users u ON u.id = a.user_id', link: 'a.id = e.assigned_to' }
const STAFF_NAME = "COALESCE(NULLIF(TRIM(u.first_name || ' ' || u.last_name), ''), u.email)"
export const ENQUIRY_STAFF = `(SELECT ${STAFF_NAME} FROM ${STAFF.from} WHERE ${STAFF.link})`

const SQL: Record<EnquiryKey, FieldSql> = {
  source: { kind: 'enum', expr: 'e.source' },
  status: { kind: 'enum', expr: 'e.status' },
  received: { kind: 'date', expr: 'e.received_at' },
  kind: { kind: 'enum', expr: 'e.kind' },
  waiting: { kind: 'flag', expr: ENQUIRY_WAITING },
  changed: { kind: 'date', expr: 'e.status_at' },
  // "Mine" binds the signed-in admin (ctx.adminId); no admin matches nothing.
  whose: {
    kind: 'enum',
    virtual: { mine: (ctx, bind) => `e.assigned_to = ${bind(ctx.adminId ?? null)}::uuid`, nobody: 'e.assigned_to IS NULL' },
  },
  assigned: { kind: 'values', lateral: { ...STAFF, expr: STAFF_NAME } },
  product: { kind: 'values', expr: ENQUIRY_PRODUCT },
  state: { kind: 'values', expr: 'e.buyer_state' },
  city: { kind: 'values', expr: 'e.buyer_city' },
}

const SEARCHED = ['e.buyer_name', 'e.buyer_company', 'e.buyer_email', 'e.buyer_email_alt', 'e.product_name', 'e.category_name', 'e.subject', 'e.external_id']

export const ENQUIRIES_ENTITY: FilterEntity<EnquiryKey> = {
  key: 'enquiries',
  scope: 'enquiries:read',
  noun: 'Enquiries',
  root: 'channel_enquiries',
  alias: 'e',
  columns: [
    lc('city', 'e.buyer_city'),
    lc('state', 'e.buyer_state'),
    lc('pincode', 'e.buyer_pincode'),
    lc('country', 'e.buyer_country'),
    lc('email', 'e.buyer_email'),
    lc('quantity', 'e.quantity', 'number'),
    lc('replied', 'e.replied_at', 'datetime', { label: 'replied_at' }),
    lc('updated_at', 'e.updated_at', 'datetime'),
    changedBy(['channel_enquiries'], 'e.id'),
  ],
  fields: ENQUIRY_FIELDS,
  sql: SQL,
  period: 'received',
  search: {
    build: (q, idx) => {
      const p = `$${idx}`
      const any = SEARCHED.map(c => `${c} ILIKE ${p}`)
      any.push(`EXISTS (SELECT 1 FROM products p WHERE p.id = e.product_id AND (p.name ILIKE ${p} OR p.sku ILIKE ${p}))`)
      const params = [`%${escapeLike(q.trim())}%`]
      // A phone is found however it is written.
      const digits = q.replace(/\D/g, '')
      if (digits.length >= 5 && !/[a-z]/i.test(q)) {
        any.push(...['e.buyer_phone', 'e.buyer_phone_alt'].map(c => `regexp_replace(${c}, '[^0-9]', '', 'g') LIKE $${idx + 1}`))
        params.push(`%${digits.slice(-10)}%`)
      }
      return { clause: `(${any.join(' OR ')})`, params, nextIdx: idx + params.length }
    },
  },
  facets: true,
  // Value help and export run outside the list page: "mine" needs the signed-in admin.
  context: async q => {
    if (!q.whose?.split('|').includes('mine')) return {}
    const { getAdminSession } = await import('@/lib/auth/admin-auth')
    return { adminId: (await getAdminSession())?.adminId ?? null }
  },
  export: {
    columns: [
      col('received', 'Received on', localTime('e.received_at')),
      col('source', 'Source', worded('e.source', ENQUIRY_SOURCES.map(s => ({ value: s.id, label: s.name })))),
      col('external_id', 'Number at the source', 'e.external_id'),
      col('kind', 'Type', worded('e.kind', ENQUIRY_KIND_OPTIONS)),
      col('status', 'Status', worded('e.status', ENQUIRY_STATUS_OPTIONS)),
      col('buyer', 'Buyer', 'e.buyer_name'),
      col('company', 'Company', 'e.buyer_company'),
      col('phone', 'Phone', 'e.buyer_phone'),
      col('email', 'Email', 'e.buyer_email'),
      col('city', 'City', 'e.buyer_city'),
      col('state', 'State', 'e.buyer_state'),
      col('pincode', 'PIN code', 'e.buyer_pincode'),
      col('country', 'Country', 'e.buyer_country'),
      col('product', 'Product asked for', 'e.product_name'),
      col('category', 'Category', 'e.category_name'),
      col('matched', 'Product in the store', '(SELECT p.name FROM products p WHERE p.id = e.product_id)'),
      col('quantity', 'Quantity', 'e.quantity'),
      col('message', 'Message', 'e.message'),
      col('assigned', 'Assigned to', ENQUIRY_STAFF),
      col('quotation', 'Quotation', '(SELECT q.quote_number FROM quotations q WHERE q.id = e.quotation_id)'),
      col('replied', 'Replied on', localTime('e.replied_at')),
      col('note', 'Note', 'e.note'),
    ],
    keyset: ['e.received_at', 'e.id'],
  },
}
