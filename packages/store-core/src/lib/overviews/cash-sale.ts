import type { FilterScope } from '@jeffi/list-filters'
import type { Bucket, Period } from '@/lib/overview/period'
import type { AttentionItem } from '@/lib/overview/attention'
import { queryMany, queryOne } from '@/lib/shared/db'
import { STORE_TZ } from '@/lib/filters/entities/shared'
import {
  BOUNDS,
  TODAY,
  bucketsCte,
  byPeriod,
  inBucket,
  num,
  periodArgs,
  storeDay,
  str,
  type Row,
} from './sales-documents'
import { CURRENCY_COL, amountParam, billsInRupees, wholeMoney } from './store-figures'

// Counter (POS) sales from cash_sales, dated by invoice_date like the cash-sale list. A cancelled
// sale (status 'cancelled') is excluded from sales and counted separately. Cash sales record no
// cashier, so there is no per-cashier split.

const AT = 'COALESCE(cs.invoice_date, cs.created_at)'
const LIVE = `cs.status <> 'cancelled'`
export const CANCEL_RATE_WARN = 0.1

/** `f` / `f1`: list filters on cs, binding after the three period args / from $1. */
export const cashSaleSql = (f = '', f1 = '') => ({
  kpis: `WITH ${BOUNDS}
    SELECT CASE WHEN ${AT} >= b.c0 THEN 'cur' ELSE 'prev' END AS period,
           COUNT(*) FILTER (WHERE ${LIVE}) AS bills,
           COALESCE(SUM(cs.total_amount) FILTER (WHERE ${LIVE}), 0) AS sales,
           COALESCE(SUM(cs.taxable_amount) FILTER (WHERE ${LIVE}), 0) AS taxable,
           COALESCE(SUM(cs.cgst_amount + cs.sgst_amount + cs.igst_amount) FILTER (WHERE ${LIVE}), 0) AS gst,
           COUNT(*) FILTER (WHERE NOT ${LIVE}) AS cancelled,
           COALESCE(SUM(cs.total_amount) FILTER (WHERE NOT ${LIVE}), 0) AS cancelled_value,
           COUNT(DISTINCT ${storeDay(AT)}) FILTER (WHERE ${LIVE}) AS trading_days
      FROM cash_sales cs, b
     WHERE ${AT} >= b.p0 AND ${AT} < b.c1${f}
     GROUP BY 1`,
  units: `WITH ${BOUNDS}
    SELECT CASE WHEN ${AT} >= b.c0 THEN 'cur' ELSE 'prev' END AS period,
           COALESCE(SUM(csi.quantity), 0) AS units, COUNT(*) AS lines
      FROM cash_sale_items csi JOIN cash_sales cs ON cs.id = csi.sale_id, b
     WHERE ${LIVE} AND ${AT} >= b.p0 AND ${AT} < b.c1${f}
     GROUP BY 1`,
  today: `SELECT
      COUNT(*) FILTER (WHERE ${storeDay(AT)} = ${TODAY}) AS bills,
      COALESCE(SUM(cs.total_amount) FILTER (WHERE ${storeDay(AT)} = ${TODAY}), 0) AS sales,
      COUNT(*) FILTER (WHERE ${storeDay(AT)} = ${TODAY} - 7) AS last_week_bills,
      COALESCE(SUM(cs.total_amount) FILTER (WHERE ${storeDay(AT)} = ${TODAY} - 7), 0) AS last_week_sales
    FROM cash_sales cs
    WHERE ${LIVE} AND ${AT} >= now() - INTERVAL '9 days'${f1}`,
  byMode: `WITH ${BOUNDS}
    SELECT cs.payment_mode AS mode, COUNT(*) AS n, SUM(cs.total_amount) AS amount
      FROM cash_sales cs, b
     WHERE ${LIVE} AND ${AT} >= b.c0 AND ${AT} < b.c1${f}
     GROUP BY 1 ORDER BY amount DESC`,
  byHour: `WITH ${BOUNDS}
    SELECT h AS hour, COUNT(cs.id) AS n, COALESCE(SUM(cs.total_amount), 0) AS amount
      FROM generate_series(0, 23) h
      CROSS JOIN b
      LEFT JOIN cash_sales cs ON ${LIVE} AND ${AT} >= b.c0 AND ${AT} < b.c1
                             AND EXTRACT(HOUR FROM ${AT} AT TIME ZONE ${STORE_TZ}) = h${f}
     GROUP BY h ORDER BY h`,
  topItems: `WITH ${BOUNDS}
    SELECT csi.product_id, MIN(csi.product_name) AS name, COALESCE(SUM(csi.quantity), 0) AS units,
           COALESCE(SUM(csi.total_price), 0) AS amount, COUNT(DISTINCT cs.id) AS bills
      FROM cash_sale_items csi JOIN cash_sales cs ON cs.id = csi.sale_id, b
     WHERE ${LIVE} AND ${AT} >= b.c0 AND ${AT} < b.c1${f}
     GROUP BY csi.product_id, csi.variant_id, csi.sub_variant_id, CASE WHEN csi.product_id IS NULL THEN csi.product_name END
     ORDER BY amount DESC LIMIT 10`,
  unlinked: `WITH ${BOUNDS}
    SELECT COUNT(*) AS lines, COALESCE(SUM(csi.total_price), 0) AS amount, ${CURRENCY_COL}
      FROM cash_sale_items csi JOIN cash_sales cs ON cs.id = csi.sale_id, b
     WHERE ${LIVE} AND csi.product_id IS NULL AND ${AT} >= b.c0 AND ${AT} < b.c1${f}`,
  series: (bucket: Bucket) => `WITH ${BOUNDS}, ${bucketsCte(bucket)}
    SELECT to_char(k.bucket, 'YYYY-MM-DD') AS label, COUNT(cs.id) AS bills, COALESCE(SUM(cs.total_amount), 0) AS sales
      FROM k CROSS JOIN b
      LEFT JOIN cash_sales cs ON ${LIVE} AND ${AT} >= b.c0 AND ${AT} < b.c1 AND ${inBucket(AT, bucket)}${f}
     GROUP BY k.bucket ORDER BY k.bucket`,
})

export const CASH_SALE_SQL = cashSaleSql()


export interface CashSaleStats {
  bills: number
  sales: number
  taxable: number
  gst: number
  cancelled: number
  cancelledValue: number
  tradingDays: number
  avgBill: number | null
  perDay: number | null
  cancelRate: number | null
}

export function cashSaleStats(r: Row | undefined): CashSaleStats {
  const bills = num(r?.bills)
  const sales = num(r?.sales)
  const cancelled = num(r?.cancelled)
  const tradingDays = num(r?.trading_days)
  return {
    bills,
    sales,
    taxable: num(r?.taxable),
    gst: num(r?.gst),
    cancelled,
    cancelledValue: num(r?.cancelled_value),
    tradingDays,
    avgBill: bills ? sales / bills : null,
    perDay: tradingDays ? sales / tradingDays : null,
    cancelRate: bills + cancelled ? cancelled / (bills + cancelled) : null,
  }
}

const MODE_LABELS: Record<string, string> = {
  cash: 'Cash',
  upi_qr: 'UPI (QR)',
  upi: 'UPI',
  card: 'Card',
  bank_transfer: 'Bank transfer',
}
export const paymentModeLabel = (m: string) =>
  MODE_LABELS[m] ?? m.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase())

export function cashSaleAttention(a: {
  current: CashSaleStats
  unlinkedLines: number
  unlinkedAmount: number
  /** The store's, INR when not given. */
  currency?: string | null
}): AttentionItem[] {
  const out: AttentionItem[] = []
  const { cancelled, cancelledValue, cancelRate } = a.current
  const rupee = billsInRupees(a.currency)
  if (cancelled)
    out.push({
      key: 'cancelled',
      severity: cancelRate != null && cancelRate >= CANCEL_RATE_WARN ? 'warning' : 'info',
      title: `${cancelled} cash sale${cancelled === 1 ? '' : 's'} cancelled in this period`,
      sub: `${wholeMoney(cancelledValue, a.currency)} reversed${cancelRate != null ? `, ${(cancelRate * 100).toFixed(1)}% of bills` : ''}`,
      i18n: {
        title: 'cashSale.cancelled.title',
        sub:
          cancelRate != null
            ? rupee ? 'cashSale.cancelled.subRate' : 'cashSale.cancelled.subRateAbroad'
            : rupee ? 'cashSale.cancelled.sub' : 'cashSale.cancelled.subAbroad',
        params: { count: cancelled, amount: amountParam(cancelledValue, a.currency), rate: cancelRate != null ? (cancelRate * 100).toFixed(1) : '' },
      },
      href: '/admin/cash-sale?tab=list&payment=cancelled',
    })
  if (a.unlinkedLines)
    out.push({
      key: 'unlinked',
      severity: 'info',
      title: `${a.unlinkedLines} line${a.unlinkedLines === 1 ? '' : 's'} sold without a catalogue product`,
      sub: `${wholeMoney(a.unlinkedAmount, a.currency)} not tracked against stock`,
      i18n: {
        title: 'cashSale.unlinked.title',
        sub: rupee ? 'cashSale.unlinked.sub' : 'cashSale.unlinked.subAbroad',
        params: { count: a.unlinkedLines, amount: amountParam(a.unlinkedAmount, a.currency) },
      },
    })
  return out
}

/** `scope`: the cash-sale list's filters, except its date. */
export async function loadCashSaleOverview(period: Period, scope?: FilterScope) {
  const { previous, bucket, args: periodArgsList } = periodArgs(period)
  const s4 = scope && !scope.empty ? scope.and(4) : null
  const s1 = scope && !scope.empty ? scope.and(1) : null
  const SQL = s4 && s1 ? cashSaleSql(s4.sql, s1.sql) : CASH_SALE_SQL
  const args = [...periodArgsList, ...(s4?.params ?? [])]
  const [kpiRows, unitRows, today, modes, hours, items, unlinked, series] = await Promise.all([
    queryMany<Row>(SQL.kpis, args),
    queryMany<Row>(SQL.units, args),
    s1 ? queryOne<Row>(SQL.today, s1.params) : queryOne<Row>(SQL.today),
    queryMany<Row>(SQL.byMode, args),
    queryMany<Row>(SQL.byHour, args),
    queryMany<Row>(SQL.topItems, args),
    queryOne<Row>(SQL.unlinked, args),
    queryMany<Row>(SQL.series(bucket), args),
  ])
  const kpis = byPeriod(kpiRows, cashSaleStats)
  return {
    period,
    previous,
    bucket,
    kpis,
    units: byPeriod(unitRows, r => ({ units: num(r?.units), lines: num(r?.lines) })),
    today: {
      bills: num(today?.bills),
      sales: num(today?.sales),
      lastWeekBills: num(today?.last_week_bills),
      lastWeekSales: num(today?.last_week_sales),
    },
    byMode: modes.map(r => ({
      mode: str(r.mode),
      label: paymentModeLabel(str(r.mode)),
      count: num(r.n),
      amount: num(r.amount),
    })),
    byHour: hours.map(r => ({ hour: num(r.hour), count: num(r.n), amount: num(r.amount) })),
    topItems: items.map(r => ({
      productId: r.product_id ? str(r.product_id) : null,
      name: str(r.name),
      units: num(r.units),
      amount: num(r.amount),
      bills: num(r.bills),
    })),
    series: series.map(r => ({ label: str(r.label), bills: num(r.bills), sales: num(r.sales) })),
    filtered: !!s4,
    attention: cashSaleAttention({
      current: kpis.current,
      unlinkedLines: num(unlinked?.lines),
      unlinkedAmount: num(unlinked?.amount),
      currency: str(unlinked?.currency),
    }),
  }
}

export type CashSaleOverview = Awaited<ReturnType<typeof loadCashSaleOverview>>
