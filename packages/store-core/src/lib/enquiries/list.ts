import { buildWhere, sortClause, withColumnSorts, type FilterQuery, type SortDef } from '@jeffi/list-filters'
import { ENQUIRIES_ENTITY, ENQUIRY_PRODUCT, ENQUIRY_STAFF, ENQUIRY_WAITING } from '@/lib/filters/entities/enquiries'
import { STORE_TZ } from '@/lib/filters/entities/shared'
import { queryCount, queryMany, queryOne } from '@/lib/shared/db'
import type { EnquiryKind, EnquiryStatus } from './sources'

// The Enquiries list and its cards, over the list's filters.

export interface EnquiryRow {
  id: string
  source: string
  kind: EnquiryKind
  received_at: string
  status: EnquiryStatus
  waiting: boolean
  buyer_name: string | null
  buyer_company: string | null
  buyer_phone: string | null
  buyer_city: string | null
  buyer_state: string | null
  do_not_call: boolean
  product: string | null
  quantity: string | null
  assigned: string | null
  quotation_id: string | null
}

const SORT: SortDef = withColumnSorts({
  sorts: {
    received: 'e.received_at',
    buyer: 'COALESCE(e.buyer_company, e.buyer_name)',
    product: ENQUIRY_PRODUCT,
    place: "concat_ws(', ', e.buyer_state, e.buyer_city)",
    source: 'e.source',
    status: 'e.status',
    assigned: ENQUIRY_STAFF,
  },
  defaultSql: 'e.received_at DESC',
  tiebreak: 'e.id DESC',
}, ENQUIRIES_ENTITY)

const where = async (q: FilterQuery) => buildWhere(ENQUIRIES_ENTITY, q, 1, { ctx: await ENQUIRIES_ENTITY.context?.(q) })

export async function listEnquiries(q: FilterQuery, page: number, pageSize: number, sort?: { get(name: string): string | null }) {
  const w = await where(q)
  const [rows, total] = await Promise.all([
    queryMany<EnquiryRow>(
      `SELECT e.id::text AS id, e.source, e.kind, e.received_at, e.status, (${ENQUIRY_WAITING}) AS waiting, e.buyer_name, e.buyer_company,
              COALESCE(e.buyer_phone, e.buyer_phone_alt) AS buyer_phone, e.buyer_city, e.buyer_state, e.do_not_call, ${ENQUIRY_PRODUCT} AS product,
              e.quantity, ${ENQUIRY_STAFF} AS assigned, e.quotation_id::text AS quotation_id
         FROM channel_enquiries e
         ${w.where}
         ${sortClause(sort ?? new URLSearchParams(), SORT)}
        LIMIT $${w.nextIdx} OFFSET $${w.nextIdx + 1}`,
      [...w.params, pageSize, (Math.max(1, page) - 1) * pageSize]
    ),
    queryCount(`SELECT COUNT(*) AS count FROM channel_enquiries e ${w.where}`, w.params),
  ])
  return { rows, total }
}

export interface EnquiryCounts {
  fresh: number
  waiting: number
  quoted: number
  /** Won since the first of the month, on the store's clock. */
  won: number
}

export async function enquiryCounts(q: FilterQuery): Promise<EnquiryCounts> {
  const w = await where(q)
  const r = await queryOne<EnquiryCounts>(
    `SELECT count(*) FILTER (WHERE e.status = 'new')::int AS fresh,
            count(*) FILTER (WHERE ${ENQUIRY_WAITING})::int AS waiting,
            count(*) FILTER (WHERE e.status = 'quoted')::int AS quoted,
            count(*) FILTER (WHERE e.status = 'won' AND e.status_at >= date_trunc('month', now() AT TIME ZONE ${STORE_TZ}) AT TIME ZONE ${STORE_TZ})::int AS won
       FROM channel_enquiries e ${w.where}`,
    w.params
  )
  return r ?? { fresh: 0, waiting: 0, quoted: 0, won: 0 }
}
