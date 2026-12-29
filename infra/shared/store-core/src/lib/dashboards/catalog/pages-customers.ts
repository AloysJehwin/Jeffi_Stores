import { QUOTE_VALID_DAYS } from '@jeffi/list-filters'
import { INACTIVE_ORDER } from '@/lib/overviews/catalog'
import { OPEN_RFQ_STATUSES } from '@/lib/overviews/business-rfqs'
import { STORE_TZ, type Cube, type Measure } from './types'

// Customer, quote, review and loyalty values of the admin pages the catalog had no measure for.

const m = (cube: string, id: string, group: string, expr: string, format: Measure['format'], time: string | null, extra: Partial<Measure> = {}): Measure => ({
  id: `${cube}.${id}`,
  cube,
  group,
  expr,
  format,
  time,
  ...extra,
})

const STORE_TODAY = `(NOW() AT TIME ZONE ${STORE_TZ})::date`

// Every account row, merged and deleted ones too: the customers list and the CRM count them so.
export const accountsCube: Cube = {
  id: 'accounts',
  scope: 'customers:read',
  from: 'users u',
  time: { created: { sql: 'u.created_at', type: 'ts' } },
  dims: {},
}

// The customers list (CUSTOMERS_ENTITY): registered accounts, service accounts left out.
const LISTED = `u.is_guest = false AND u.user_type IS DISTINCT FROM 'service_account'`

const accountMeasures: Measure[] = [
  m('accounts', 'signups', 'customers', 'COUNT(*) FILTER (WHERE u.is_guest = false)', 'count', 'created'),
  m('accounts', 'new', 'customers', 'COUNT(*) FILTER (WHERE u.is_guest = false AND u.merged_to_user_id IS NULL)', 'count', 'created'),
  m('accounts', 'listed', 'customers', `COUNT(*) FILTER (WHERE ${LISTED})`, 'count', null),
  m('accounts', 'active', 'customers', `COUNT(*) FILTER (WHERE ${LISTED} AND u.is_active AND NOT u.is_flagged)`, 'count', null),
  m('accounts', 'inactive', 'customers', `COUNT(*) FILTER (WHERE ${LISTED} AND NOT u.is_active AND NOT u.is_flagged)`, 'count', null),
  m('accounts', 'flagged', 'customers', `COUNT(*) FILTER (WHERE ${LISTED} AND u.is_flagged)`, 'count', null, { better: 'down' }),
]

// Quotations overview (lib/overviews/quotations): sent = final, open = final and not converted, aged from the quote date.
const FINAL = `q.status = 'final'`
const OPEN_QUOTE = `q.status = 'final' AND q.converted_order_id IS NULL`
const AGE = `(${STORE_TODAY} - q.quote_date)`

const quoteMeasures: Measure[] = [
  m('quotations', 'sent_avg', 'quotes', `COALESCE(SUM(q.total_amount) FILTER (WHERE ${FINAL}), 0) / NULLIF(COUNT(*) FILTER (WHERE ${FINAL}), 0)`, 'money', 'dated'),
  m('quotations', 'conversion', 'quotes', `(COUNT(*) FILTER (WHERE q.converted_order_id IS NOT NULL))::numeric / NULLIF(COUNT(*) FILTER (WHERE ${FINAL}), 0)`, 'pct', 'dated'),
  m('quotations', 'open_value', 'quotes', `COALESCE(SUM(q.total_amount) FILTER (WHERE ${OPEN_QUOTE} AND ${AGE} <= ${QUOTE_VALID_DAYS}), 0)`, 'money', null),
  m('quotations', 'expiring', 'quotes', `COUNT(*) FILTER (WHERE ${OPEN_QUOTE} AND ${AGE} BETWEEN ${QUOTE_VALID_DAYS - 7} AND ${QUOTE_VALID_DAYS})`, 'count', null),
  m('quotations', 'lapsed', 'quotes', `COUNT(*) FILTER (WHERE ${OPEN_QUOTE} AND ${AGE} > ${QUOTE_VALID_DAYS})`, 'count', null, { better: 'down' }),
]

// RFQ overview (lib/overviews/business-rfqs): quoted is the converted quotation's total, won its order unless cancelled or returned.
const RFQ_OPEN = `(${OPEN_RFQ_STATUSES.map(s => `'${s}'`).join(', ')})`

const rfqPageMeasures: Measure[] = [
  m('rfqs', 'open', 'quotes', `COUNT(*) FILTER (WHERE rq.status IN ${RFQ_OPEN})`, 'count', null),
  m('rfqs', 'conversion', 'quotes', `(COUNT(*) FILTER (WHERE rq.status = 'converted'))::numeric / NULLIF(COUNT(*), 0)`, 'pct', 'created'),
  m('rfqs', 'quoted_value', 'quotes', 'COALESCE(SUM((SELECT q.total_amount FROM quotations q WHERE q.id = rq.converted_quotation_id)), 0)', 'money', 'created'),
  m('rfqs', 'won_value', 'quotes', `COALESCE(SUM((SELECT o.total_amount FROM quotations q JOIN orders o ON o.id = q.converted_order_id WHERE q.id = rq.converted_quotation_id AND o.status NOT IN ${INACTIVE_ORDER})), 0)`, 'money', 'created'),
]

// Reviews overview (api/admin/reviews/overview).
const reviewPageMeasures: Measure[] = [
  m('reviews', 'positive', 'reviews', 'COUNT(*) FILTER (WHERE pr.rating >= 4)', 'count', 'created'),
  m('reviews', 'with_photos', 'reviews', 'COUNT(*) FILTER (WHERE cardinality(pr.image_urls) > 0)', 'count', 'created'),
  m('reviews', 'pending', 'reviews', 'COUNT(*) FILTER (WHERE pr.is_approved = false)', 'count', null, { better: 'down' }),
]

// Loyalty on the programs overview (lib/overviews/customer-programs): a refunded redemption counts against redeemed, not issued.
const loyaltyPageMeasures: Measure[] = [
  m('loyalty', 'issued', 'programs', `COALESCE(SUM(ll.delta) FILTER (WHERE ll.delta > 0 AND ll.reason <> 'redeem_refund'), 0)`, 'number', 'created'),
  m('loyalty', 'redeemed_net', 'programs', `COALESCE(-SUM(ll.delta) FILTER (WHERE ll.reason IN ('redeem', 'redeem_refund')), 0)`, 'number', 'created'),
  m('loyalty', 'reversed', 'programs', `COALESCE(-SUM(ll.delta) FILTER (WHERE ll.reason IN ('order_reversal', 'referral_reversal')), 0)`, 'number', 'created', { better: 'down' }),
  m('loyalty', 'active_members', 'programs', 'COUNT(DISTINCT ll.user_id) FILTER (WHERE ll.delta <> 0)', 'count', 'created'),
]

export const customerPageCubes: Cube[] = [accountsCube]

export const customerPageMeasures: Measure[] = [...accountMeasures, ...quoteMeasures, ...rfqPageMeasures, ...reviewPageMeasures, ...loyaltyPageMeasures]
