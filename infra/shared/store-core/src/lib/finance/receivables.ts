import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { bucketFor, previousPeriod, type Period } from '@/lib/overview/period'
import { fillSeries } from './overview-period'

// Receivables overview backing the Finance → Receivables tab. An order is a receivable while
// payment_status is unpaid or partial and status is live, as after a refused cancellation. Aging
// runs off COALESCE(invoice_date, created_at) against the store's today. Figures, aging, debtors and
// the list are what is owed today, whatever the period; only the trend chart follows the period's
// invoice days.

// The store's own zone, read in SQL from its settings (India's when unset).
const STORE_TZ = '(SELECT public.store_tz())'
const TODAY = `(NOW() AT TIME ZONE ${STORE_TZ})::date`
const INV = `COALESCE(o.invoice_date, o.created_at)`
const IN_PERIOD = `${INV} >= ($1::date::timestamp AT TIME ZONE ${STORE_TZ}) AND ${INV} < (($2::date + 1)::timestamp AT TIME ZONE ${STORE_TZ})`
const OPEN = `o.payment_status IN ('unpaid','partial') AND o.status NOT IN ('draft','cancelled','returned')`

/** An invoice's day in the store's zone, how many have passed since and its aging bucket. */
const invoiceDays = () => {
  const DAY = `(${INV} AT TIME ZONE ${STORE_TZ})::date`
  const DAYS = `(${TODAY} - ${DAY})`
  return { DAY, DAYS, AGE_CASE: `CASE WHEN ${DAYS} <= 30 THEN 'd0_30' WHEN ${DAYS} <= 60 THEN 'd31_60' ELSE 'd60_plus' END` }
}
type InvoiceDays = ReturnType<typeof invoiceDays>

const AGING_KEYS = ['d0_30', 'd31_60', 'd60_plus'] as const
export type ReceivablesAgingKey = (typeof AGING_KEYS)[number]

const n = (v: unknown) => (v == null ? 0 : Number(v) || 0)

export interface ReceivableTotals {
  outstanding: number
  invoice_count: number
  overdue: number
  avg_days: number
}

export interface ReceivableAgingRow {
  key: ReceivablesAgingKey
  amount: number
  count: number
}

export interface ReceivableDebtorRow {
  user_id: string | null
  order_id: string
  customer_name: string
  customer_phone: string | null
  outstanding: number
  invoice_count: number
  oldest_days: number
}

export interface ReceivableOpenRow {
  order_id: string
  order_number: string
  invoice_number: string | null
  customer_name: string
  user_id: string | null
  total_amount: number
  invoice_date: string
  days_outstanding: number
  aging_bucket: ReceivablesAgingKey
  payment_status: string
  /** Over 30 days since the invoice (no payment terms are kept for customers). */
  overdue: boolean
}

async function totals({ DAYS }: InvoiceDays): Promise<ReceivableTotals> {
  const row = await queryOne<Record<string, string>>(
    `SELECT COUNT(*) AS invoice_count,
       COALESCE(SUM(o.total_amount), 0) AS outstanding,
       COALESCE(SUM(o.total_amount) FILTER (WHERE ${DAYS} > 60), 0) AS overdue,
       COALESCE(AVG(${DAYS}), 0) AS avg_days
     FROM orders o WHERE ${OPEN}`
  ).catch(() => null)
  return {
    outstanding: n(row?.outstanding),
    invoice_count: n(row?.invoice_count),
    overdue: n(row?.overdue),
    avg_days: Math.round(n(row?.avg_days)),
  }
}

async function byAging({ AGE_CASE }: InvoiceDays): Promise<ReceivableAgingRow[]> {
  const rows = await queryMany<Record<string, string>>(
    `SELECT ${AGE_CASE} AS key, COUNT(*) AS count, COALESCE(SUM(o.total_amount), 0) AS amount
     FROM orders o WHERE ${OPEN} GROUP BY 1`
  ).catch(() => [])
  const map = new Map(rows.map(r => [r.key, { count: n(r.count), amount: n(r.amount) }]))
  return AGING_KEYS.map(k => ({ key: k, ...(map.get(k) ?? { count: 0, amount: 0 }) }))
}

// One line per customer: the account; for an invoice without one, its GSTIN, else its phone (last ten digits, so a number
// written with or without the country code is one; a single digit repeated is no number), its mail address, its name, else
// the invoice itself. An invoice with an account never joins one without.
const DIGITS = `regexp_replace(COALESCE(o.customer_phone, ''), '\\D', '', 'g')`
const GSTIN = `NULLIF(upper(regexp_replace(COALESCE(o.buyer_gstin, ''), '\\s', '', 'g')), '')`
const DEBTOR = `CASE WHEN o.user_id IS NOT NULL THEN 'u:' || o.user_id::text
    WHEN ${GSTIN} IS NOT NULL THEN 'g:' || ${GSTIN}
    WHEN length(${DIGITS}) >= 7 AND ${DIGITS} !~ '^(\\d)\\1*$' THEN 'p:' || right(${DIGITS}, 10)
    WHEN NULLIF(lower(trim(o.customer_email)), '') IS NOT NULL THEN 'e:' || lower(trim(o.customer_email))
    WHEN NULLIF(lower(trim(o.customer_name)), '') IS NOT NULL THEN 'n:' || lower(trim(o.customer_name))
    ELSE 'o:' || o.id::text END`
/** A line's value from its newest open invoice that has one. */
const NEWEST = (col: string) => `(array_agg(${col} ORDER BY (NULLIF(${col}, '') IS NULL), ${INV} DESC, o.created_at DESC))[1]`

async function topDebtors({ DAYS }: InvoiceDays): Promise<ReceivableDebtorRow[]> {
  const rows = await queryMany<Record<string, string | number | null>>(
    `SELECT MIN(o.user_id::text) AS user_id,
       (array_agg(o.id::text ORDER BY ${INV} DESC, o.created_at DESC))[1] AS order_id,
       ${NEWEST('o.customer_name')} AS customer_name,
       ${NEWEST('o.customer_phone')} AS customer_phone,
       COUNT(*) AS invoice_count,
       COALESCE(SUM(o.total_amount), 0) AS outstanding,
       MAX(${DAYS}) AS oldest_days
     FROM orders o WHERE ${OPEN}
     GROUP BY ${DEBTOR} ORDER BY outstanding DESC, oldest_days DESC, order_id LIMIT 10`
  ).catch(() => [])
  return rows.map(r => ({
    user_id: (r.user_id as string | null) ?? null,
    order_id: String(r.order_id ?? ''),
    customer_name: String(r.customer_name ?? ''),
    customer_phone: (r.customer_phone as string | null) ?? null,
    outstanding: n(r.outstanding),
    invoice_count: n(r.invoice_count),
    oldest_days: n(r.oldest_days),
  }))
}

/** Every open invoice, oldest first: no limit, so the list adds up to the Outstanding figure. */
async function openInvoices({ DAY, DAYS, AGE_CASE }: InvoiceDays): Promise<ReceivableOpenRow[]> {
  const rows = await queryMany<Record<string, string | number | null>>(
    `SELECT o.id::text AS order_id, o.order_number, o.invoice_number, o.customer_name,
       o.user_id::text AS user_id, o.total_amount,
       ${DAY}::text AS invoice_date,
       ${DAYS} AS days_outstanding, ${AGE_CASE} AS aging_bucket, o.payment_status
     FROM orders o WHERE ${OPEN}
     ORDER BY ${INV}, o.created_at, o.id`
  ).catch(() => [])
  return rows.map(r => ({
    order_id: String(r.order_id ?? ''),
    order_number: String(r.order_number ?? ''),
    invoice_number: (r.invoice_number as string | null) ?? null,
    customer_name: String(r.customer_name ?? ''),
    user_id: (r.user_id as string | null) ?? null,
    total_amount: n(r.total_amount),
    invoice_date: String(r.invoice_date ?? ''),
    days_outstanding: n(r.days_outstanding),
    aging_bucket: (String(r.aging_bucket ?? 'd0_30') as ReceivablesAgingKey),
    payment_status: String(r.payment_status ?? ''),
    overdue: n(r.days_outstanding) > 30,
  }))
}

export async function getReceivablesOverview(p: Period) {
  const prev = previousPeriod(p)
  const bucket = bucketFor(p)
  const days = invoiceDays()
  const [current, by_aging, top_debtors, open_invoices, seriesRows] = await Promise.all([
    totals(days),
    byAging(days),
    topDebtors(days),
    openInvoices(days),
    queryMany<{ b: string; k: string; v: string }>(
      `SELECT date_trunc($3::text, ${days.DAY})::date::text AS b, ${days.AGE_CASE} AS k,
         COALESCE(SUM(o.total_amount), 0) AS v
       FROM orders o WHERE ${OPEN} AND ${IN_PERIOD} GROUP BY 1, 2`,
      [p.from, p.to, bucket]
    ).catch(() => []),
  ])
  return {
    range: p,
    previous_range: prev,
    bucket,
    current,
    series: fillSeries(p, bucket, [...AGING_KEYS], seriesRows),
    by_aging,
    top_debtors,
    open_invoices,
  }
}

export type ReceivablesOverview = Awaited<ReturnType<typeof getReceivablesOverview>>
