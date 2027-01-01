import { boughtAt } from '@jeffi/api-contracts/src/made-by-us'
import { BUSINESS_ORDER_SQL, queryOne, queryMany, queryCount, type AnalyticsRange } from './shared'
import { getDashboardInsights, type DashboardInsights } from '@/lib/shared/dashboard-insights'
import { DashboardStats } from '@/types'
import { MARKETPLACE_SOURCES_SQL } from '@/lib/marketplace/sources'
import { fulfilledSql } from '@/lib/orders/fulfilled-status'
import type { DashboardSeries } from '@/lib/dashboard/activity-types'

// "Today" and "this month" start on the store's clock ('Asia/Kolkata' for an Indian store), read once a query.
const TZ = '(SELECT public.store_tz())'
/** The start of the store's current day or month, moved back by `back` (e.g. "1 month"), as a timestamptz. */
const localStart = (unit: 'day' | 'month', back?: string) =>
  `((date_trunc('${unit}', NOW() AT TIME ZONE ${TZ})${back ? ` - INTERVAL '${back}'` : ''}) AT TIME ZONE ${TZ})`
/** This moment on the store's clock moved back by `back`, as a timestamptz. */
const localNow = (back: string) => `(((NOW() AT TIME ZONE ${TZ}) - INTERVAL '${back}') AT TIME ZONE ${TZ})`
// Drafts are not orders (a NULL status still counts); what was sold leaves cancelled orders out as well.
const NOT_DRAFT = `status IS DISTINCT FROM 'draft'`
const SOLD = `COALESCE(o.status, '') NOT IN ('draft', 'cancelled')`
// Paid in the shop or the portal; a counter sale, a typed invoice or a marketplace's order was not paid online.
const PAID_ONLINE = `COALESCE(source, 'online') IN ('online', 'business')`

export async function getDashboardStats(): Promise<DashboardStats> {
  try {
    const [
      totalProducts,
      totalOrders,
      revenueResult,
      totalCustomers,
      lowStockProducts,
      pendingOrders,
      newCustomersThisMonth,
    ] = await Promise.all([
      queryCount('SELECT COUNT(*) FROM products'),
      queryCount(`SELECT COUNT(*) FROM orders WHERE ${NOT_DRAFT}`),
      queryOne<{ total: string; online: string; offline: string }>(
        `
        SELECT
          COALESCE(SUM(total_amount), 0) AS total,
          COALESCE(SUM(CASE WHEN source = 'online' THEN total_amount ELSE 0 END), 0) AS online,
          COALESCE(SUM(CASE WHEN source = 'offline' THEN total_amount ELSE 0 END), 0) AS offline
        FROM orders WHERE payment_status = $1 AND NOT is_test AND ${NOT_DRAFT}
      `,
        ['paid']
      ),
      queryCount('SELECT COUNT(*) FROM users WHERE is_active = $1 AND is_guest = $2', [true, false]),
      queryCount("SELECT COUNT(*) FROM products WHERE stock_status = 'Low Stock' AND is_digital = false"),
      queryCount('SELECT COUNT(*) FROM orders WHERE status = $1', ['pending']),
      queryCount(
        `SELECT COUNT(*) FROM users WHERE is_active = TRUE AND is_guest = FALSE AND created_at >= ${localStart('month')}`
      ),
    ])

    const [onlineOrders, offlineOrders] = await Promise.all([
      queryCount(`SELECT COUNT(*) FROM orders WHERE source = 'online' AND ${NOT_DRAFT}`),
      queryCount(`SELECT COUNT(*) FROM orders WHERE source = 'offline' AND ${NOT_DRAFT}`),
    ])

    return {
      totalProducts,
      totalOrders,
      onlineOrders,
      offlineOrders,
      totalRevenue: parseFloat(revenueResult?.total || '0'),
      onlineRevenue: parseFloat(revenueResult?.online || '0'),
      offlineRevenue: parseFloat(revenueResult?.offline || '0'),
      totalCustomers,
      newCustomersThisMonth,
      lowStockProducts,
      pendingOrders,
    }
  } catch {
    return {
      totalProducts: 0,
      totalOrders: 0,
      onlineOrders: 0,
      offlineOrders: 0,
      totalRevenue: 0,
      onlineRevenue: 0,
      offlineRevenue: 0,
      totalCustomers: 0,
      newCustomersThisMonth: 0,
      lowStockProducts: 0,
      pendingOrders: 0,
    }
  }
}

export async function getDashboardMetrics() {
  const [periodRevenue, orderFunnel, topProducts, recentOrders] = await Promise.all([
    queryOne<{
      this_month_revenue: string
      last_month_revenue: string
      this_month_orders: string
      last_month_orders: string
      this_month_customers: string
      last_month_customers: string
      today_revenue: string
      yesterday_revenue: string
      online_revenue: string
      offline_revenue: string
      marketplace_revenue: string
    }>(`
      SELECT
        COALESCE(SUM(CASE WHEN created_at >= ${localStart('month')} AND payment_status = 'paid' AND NOT is_test THEN total_amount ELSE 0 END), 0) AS this_month_revenue,
        COALESCE(SUM(CASE WHEN created_at >= ${localStart('month', '1 month')} AND created_at < ${localStart('month')} AND payment_status = 'paid' AND NOT is_test THEN total_amount ELSE 0 END), 0) AS last_month_revenue,
        COUNT(CASE WHEN created_at >= ${localStart('month')} THEN 1 END) AS this_month_orders,
        COUNT(CASE WHEN created_at >= ${localStart('month', '1 month')} AND created_at < ${localStart('month')} THEN 1 END) AS last_month_orders,
        COALESCE(SUM(CASE WHEN created_at >= ${localStart('day')} AND payment_status = 'paid' AND NOT is_test THEN total_amount ELSE 0 END), 0) AS today_revenue,
        COALESCE(SUM(CASE WHEN created_at >= ${localStart('day', '1 day')} AND created_at < ${localStart('day')} AND payment_status = 'paid' AND NOT is_test THEN total_amount ELSE 0 END), 0) AS yesterday_revenue,
        COALESCE(SUM(CASE WHEN payment_status = 'paid' AND NOT is_test AND source = 'online' THEN total_amount ELSE 0 END), 0) AS online_revenue,
        COALESCE(SUM(CASE WHEN payment_status = 'paid' AND NOT is_test AND source = 'offline' THEN total_amount ELSE 0 END), 0) AS offline_revenue,
        COALESCE(SUM(CASE WHEN payment_status = 'paid' AND NOT is_test AND source IN ${MARKETPLACE_SOURCES_SQL} THEN total_amount ELSE 0 END), 0) AS marketplace_revenue
      FROM orders WHERE ${NOT_DRAFT}
    `),
    queryOne<{
      pending: string
      processing: string
      shipped: string
      out_for_delivery: string
      delivered: string
      cancelled: string
    }>(`
      SELECT
        COUNT(CASE WHEN status = 'pending' THEN 1 END) AS pending,
        COUNT(CASE WHEN status IN ('confirmed','processing') THEN 1 END) AS processing,
        COUNT(CASE WHEN status = 'shipped' THEN 1 END) AS shipped,
        COUNT(CASE WHEN status = 'out_for_delivery' THEN 1 END) AS out_for_delivery,
        COUNT(CASE WHEN ${fulfilledSql('')} THEN 1 END) AS delivered,
        COUNT(CASE WHEN status = 'cancelled' THEN 1 END) AS cancelled
      FROM orders
    `),
    queryMany<{ product_id: string; name: string; total_qty: string; total_revenue: string }>(`
      SELECT
        oi.product_id,
        p.name,
        SUM(oi.quantity) AS total_qty,
        SUM(oi.total_price) AS total_revenue
      FROM order_items oi
      JOIN products p ON oi.product_id = p.id
      JOIN orders o ON oi.order_id = o.id
      WHERE o.created_at >= ${localStart('month')} AND ${SOLD}
      GROUP BY oi.product_id, p.name
      ORDER BY total_qty DESC
      LIMIT 5
    `),
    queryMany(`
      SELECT
        o.id, o.order_number, o.customer_name, o.total_amount,
        o.status, o.payment_status, o.source, o.created_at,
        json_build_object(
          'id', u.id, 'email', u.email,
          'first_name', u.first_name, 'last_name', u.last_name
        ) AS users
      FROM orders o
      LEFT JOIN users u ON o.user_id = u.id
      WHERE o.status IS DISTINCT FROM 'draft'
      ORDER BY o.created_at DESC
      LIMIT 5
    `),
  ])

  const pct = (a: number, b: number) => (b === 0 ? null : Math.round(((a - b) / b) * 100))

  const thisRevenue = parseFloat(periodRevenue?.this_month_revenue || '0')
  const lastRevenue = parseFloat(periodRevenue?.last_month_revenue || '0')
  const thisOrders = parseInt(periodRevenue?.this_month_orders || '0')
  const lastOrders = parseInt(periodRevenue?.last_month_orders || '0')
  const todayRevenue = parseFloat(periodRevenue?.today_revenue || '0')
  const yesterdayRevenue = parseFloat(periodRevenue?.yesterday_revenue || '0')
  const onlineRevenue = parseFloat(periodRevenue?.online_revenue || '0')
  const offlineRevenue = parseFloat(periodRevenue?.offline_revenue || '0')
  const marketplaceRevenue = parseFloat(periodRevenue?.marketplace_revenue || '0')

  return {
    revenue: {
      thisMonth: thisRevenue,
      lastMonth: lastRevenue,
      pctChange: pct(thisRevenue, lastRevenue),
      today: todayRevenue,
      yesterday: yesterdayRevenue,
      todayPct: pct(todayRevenue, yesterdayRevenue),
      online: onlineRevenue,
      offline: offlineRevenue,
      marketplace: marketplaceRevenue,
      total: onlineRevenue + offlineRevenue + marketplaceRevenue,
    },
    orders: {
      thisMonth: thisOrders,
      lastMonth: lastOrders,
      pctChange: pct(thisOrders, lastOrders),
    },
    funnel: {
      pending: parseInt(orderFunnel?.pending || '0'),
      processing: parseInt(orderFunnel?.processing || '0'),
      shipped: parseInt(orderFunnel?.shipped || '0'),
      outForDelivery: parseInt(orderFunnel?.out_for_delivery || '0'),
      delivered: parseInt(orderFunnel?.delivered || '0'),
      cancelled: parseInt(orderFunnel?.cancelled || '0'),
    },
    topProducts: topProducts.map(p => ({
      id: p.product_id,
      name: p.name,
      qty: parseInt(p.total_qty),
      revenue: parseFloat(p.total_revenue),
    })),
    recentOrders,
  }
}

function rangeConfig(range: AnalyticsRange): {
  interval: string
  bucket: 'hour' | 'day' | 'week' | 'month'
  label: string
} {
  switch (range) {
    case 'today':
      return { interval: '1 day', bucket: 'hour', label: 'Today' }
    case '7d':
      return { interval: '7 days', bucket: 'day', label: 'Last 7 days' }
    case '30d':
      return { interval: '30 days', bucket: 'day', label: 'Last 30 days' }
    case '90d':
      return { interval: '90 days', bucket: 'week', label: 'Last 90 days' }
    case 'month':
      return { interval: '1 month', bucket: 'day', label: 'This month' }
    case 'year':
      return { interval: '1 year', bucket: 'month', label: 'Last 12 months' }
    default:
      return { interval: '30 days', bucket: 'day', label: 'Last 30 days' }
  }
}

const num = (v: unknown) => (v == null ? 0 : parseFloat(String(v)) || 0)
const int = (v: unknown) => (v == null ? 0 : parseInt(String(v), 10) || 0)
const pctDelta = (a: number, b: number): number | null => (b === 0 ? null : Math.round(((a - b) / b) * 100))

/** The one window every dashboard card uses for a range: current start, plus the equal-length window before it. */
export function dashboardWindow(range: AnalyticsRange): { startExpr: string; prevStartExpr: string; prevEndExpr: string } {
  if (range === 'month') return { startExpr: localStart('month'), prevStartExpr: localStart('month', '1 month'), prevEndExpr: localStart('month') }
  if (range === 'year') return { startExpr: localStart('month', '11 months'), prevStartExpr: localStart('month', '23 months'), prevEndExpr: `NOW() - INTERVAL '1 year'` }
  // Whole store days, today the last (7 days start at the store's midnight six days ago), against as many days before,
  // up to this time of day.
  const { interval } = rangeConfig(range)
  const days = parseInt(interval, 10)
  return {
    startExpr: localStart('day', days > 1 ? `${days - 1} days` : undefined),
    prevStartExpr: localStart('day', `${2 * days - 1} days`),
    prevEndExpr: localNow(interval),
  }
}

export interface DashboardPeriodCards {
  range: AnalyticsRange
  funnel: { pending: number; processing: number; shipped: number; outForDelivery: number; delivered: number; cancelled: number }
  topProducts: { id: string; name: string; qty: number; revenue: number }[]
  recentOrders: any[]
}

/** Funnel, top products and recent orders for orders placed inside the range's window (same window as the analytics). */
export async function getDashboardPeriod(range: AnalyticsRange = '30d'): Promise<DashboardPeriodCards> {
  const { startExpr } = dashboardWindow(range)
  const [orderFunnel, topProducts, recentOrders] = await Promise.all([
    queryOne<Record<string, string>>(`
      SELECT
        COUNT(CASE WHEN status = 'pending' THEN 1 END) AS pending,
        COUNT(CASE WHEN status IN ('confirmed','processing') THEN 1 END) AS processing,
        COUNT(CASE WHEN status = 'shipped' THEN 1 END) AS shipped,
        COUNT(CASE WHEN status = 'out_for_delivery' THEN 1 END) AS out_for_delivery,
        COUNT(CASE WHEN ${fulfilledSql('')} THEN 1 END) AS delivered,
        COUNT(CASE WHEN status = 'cancelled' THEN 1 END) AS cancelled
      FROM orders WHERE created_at >= ${startExpr}
    `),
    queryMany<{ product_id: string; name: string; total_qty: string; total_revenue: string }>(`
      SELECT oi.product_id, p.name, SUM(oi.quantity) AS total_qty, SUM(oi.total_price) AS total_revenue
      FROM order_items oi
      JOIN products p ON oi.product_id = p.id
      JOIN orders o ON oi.order_id = o.id
      WHERE o.created_at >= ${startExpr} AND ${SOLD}
      GROUP BY oi.product_id, p.name
      ORDER BY total_qty DESC
      LIMIT 5
    `),
    queryMany(`
      SELECT
        o.id, o.order_number, o.customer_name, o.total_amount,
        o.status, o.payment_status, o.source, o.created_at,
        json_build_object(
          'id', u.id, 'email', u.email,
          'first_name', u.first_name, 'last_name', u.last_name
        ) AS users
      FROM orders o
      LEFT JOIN users u ON o.user_id = u.id
      WHERE o.created_at >= ${startExpr} AND o.status IS DISTINCT FROM 'draft'
      ORDER BY o.created_at DESC
      LIMIT 5
    `),
  ])
  return {
    range,
    funnel: {
      pending: int(orderFunnel?.pending),
      processing: int(orderFunnel?.processing),
      shipped: int(orderFunnel?.shipped),
      outForDelivery: int(orderFunnel?.out_for_delivery),
      delivered: int(orderFunnel?.delivered),
      cancelled: int(orderFunnel?.cancelled),
    },
    topProducts: topProducts.map(p => ({
      id: p.product_id,
      name: p.name,
      qty: int(p.total_qty),
      revenue: num(p.total_revenue),
    })),
    recentOrders,
  }
}

export interface DashboardAnalytics extends DashboardSeries {
  range: AnalyticsRange
  rangeLabel: string
  kpis: {
    revenue: number
    revenuePrev: number
    revenuePct: number | null
    orders: number
    ordersPrev: number
    ordersPct: number | null
    aov: number
    aovPrev: number
    aovPct: number | null
    customers: number
    customersPrev: number
    customersPct: number | null
  }
  trend: {
    bucket: string
    label: string
    revenue: number
    orders: number
    paidOrders: number
    customers: number
    units: number
    aov: number
  }[]
  trendBucket: 'hour' | 'day' | 'week' | 'month'
  payment: { online: number; cod: number; other: number; codOutstanding: number; codOutstandingCount: number }
  topCategories: { id: string; name: string; units: number; revenue: number }[]
  topBrands: { name: string; units: number; revenue: number }[]
  customerSplit: { newCustomers: number; returningCustomers: number }
  buyerSplit: { business: number; consumer: number; businessRevenue: number; consumerRevenue: number }
  inventory: { inStock: number; lowStock: number; outOfStock: number; stockValue: number }
  returns: { total: number; rtoInTransit: number; rtoDelivered: number }
  insights: DashboardInsights
}

/**
 * Range-aware commerce analytics for the admin dashboard. Only counts revenue on
 * paid orders; order counts include all statuses. Compares to the immediately
 * preceding equal-length window for deltas. All columns verified against schema.
 */
export async function getDashboardAnalytics(range: AnalyticsRange = '30d'): Promise<DashboardAnalytics> {
  const { bucket, label, interval } = rangeConfig(range)
  const { startExpr, prevStartExpr, prevEndExpr } = dashboardWindow(range)
  // Buckets are cut on the store's clock and named by its day ('2026-12-26', '2026-12-26T15:00' by the hour).
  const cut = (col: string) => `date_trunc('${bucket}', ${col} AT TIME ZONE ${TZ})`
  const name = (local: string) => `to_char(${local}, '${bucket === 'hour' ? 'YYYY-MM-DD"T"HH24:MI' : 'YYYY-MM-DD'}')`
  // One period on. A month by its days: a calendar month on, the last days of a longer one would all land on the 28th or 30th.
  const onePeriod = range === 'month' ? `(${cut(`(${startExpr})`)} - ${cut(`(${prevStartExpr})`)})` : `INTERVAL '${interval}'`

  // Moved on first, then cut: 90 days are no whole weeks, and a week cut first would land in the one before.
  const later = `date_trunc('${bucket}', (created_at AT TIME ZONE ${TZ}) + ${onePeriod})`

  const kpiPromise = queryOne<Record<string, string>>(`
      SELECT
        COALESCE(SUM(total_amount) FILTER (WHERE created_at >= ${startExpr} AND payment_status = 'paid'), 0) AS rev,
        COALESCE(SUM(total_amount) FILTER (WHERE created_at >= ${prevStartExpr} AND created_at < ${prevEndExpr} AND payment_status = 'paid'), 0) AS rev_prev,
        COUNT(*) FILTER (WHERE created_at >= ${startExpr}) AS ord,
        COUNT(*) FILTER (WHERE created_at >= ${prevStartExpr} AND created_at < ${prevEndExpr}) AS ord_prev,
        COUNT(*) FILTER (WHERE created_at >= ${startExpr} AND payment_status = 'paid') AS paid_ord,
        COUNT(*) FILTER (WHERE created_at >= ${prevStartExpr} AND created_at < ${prevEndExpr} AND payment_status = 'paid') AS paid_ord_prev,
        COUNT(DISTINCT user_id) FILTER (WHERE created_at >= ${startExpr}) AS cust,
        COUNT(DISTINCT user_id) FILTER (WHERE created_at >= ${prevStartExpr} AND created_at < ${prevEndExpr}) AS cust_prev
      FROM orders WHERE ${NOT_DRAFT}
    `)
  const paidRevenue = kpiPromise.then(r => ({ revenue: num(r?.rev), revenuePrev: num(r?.rev_prev) }))

  const [kpiRow, trendRows, payRow, topCats, topBrandsRows, custSplit, buyerRow, invRow, retRow, insights, prevRows, convRows, flowRow] =
    await Promise.all([
      kpiPromise,
      // Trend series over the range, every bucket from its start to now (empty ones zero). Two aggregations joined by
      // bucket so the order_items fan-out doesn't inflate order-level sums (revenue/counts).
      queryMany<Record<string, string>>(`
      WITH ord AS (
        SELECT ${cut('created_at')} AS bucket,
               COALESCE(SUM(total_amount) FILTER (WHERE payment_status = 'paid'), 0) AS revenue,
               COUNT(*) AS orders,
               COUNT(*) FILTER (WHERE payment_status = 'paid') AS paid_orders,
               COUNT(DISTINCT user_id) AS customers
        FROM orders WHERE created_at >= ${startExpr} AND ${NOT_DRAFT}
        GROUP BY 1
      ),
      itm AS (
        SELECT ${cut('o.created_at')} AS bucket, COALESCE(SUM(oi.quantity), 0) AS units
        FROM orders o JOIN order_items oi ON oi.order_id = o.id
        WHERE o.created_at >= ${startExpr} AND ${SOLD}
        GROUP BY 1
      ),
      span AS (
        SELECT generate_series(${cut(`(${startExpr})`)}, ${cut('NOW()')}, INTERVAL '1 ${bucket}') AS bucket
      )
      SELECT ${name('span.bucket')} AS bucket, COALESCE(ord.revenue, 0) AS revenue, COALESCE(ord.orders, 0) AS orders,
             COALESCE(ord.paid_orders, 0) AS paid_orders, COALESCE(ord.customers, 0) AS customers, COALESCE(itm.units, 0) AS units
      FROM span LEFT JOIN ord ON ord.bucket = span.bucket LEFT JOIN itm ON itm.bucket = span.bucket
      ORDER BY span.bucket ASC
    `),
      // Payment split + COD outstanding
      queryOne<Record<string, string>>(`
      SELECT
        COALESCE(SUM(total_amount) FILTER (WHERE payment_status = 'paid' AND payment_mode NOT ILIKE '%cod%' AND ${PAID_ONLINE}), 0) AS online,
        COALESCE(SUM(total_amount) FILTER (WHERE payment_status = 'paid' AND payment_mode ILIKE '%cod%'), 0) AS cod,
        COALESCE(SUM(total_amount) FILTER (WHERE payment_status = 'paid' AND (payment_mode IS NULL OR (payment_mode NOT ILIKE '%cod%' AND NOT ${PAID_ONLINE}))), 0) AS other,
        COALESCE(SUM(total_amount) FILTER (WHERE payment_mode ILIKE '%cod%' AND payment_status <> 'paid' AND status NOT IN ('cancelled','returned')), 0) AS cod_outstanding,
        COUNT(*) FILTER (WHERE payment_mode ILIKE '%cod%' AND payment_status <> 'paid' AND status NOT IN ('cancelled','returned')) AS cod_outstanding_count
      FROM orders
      WHERE created_at >= ${startExpr} AND ${NOT_DRAFT}
    `),
      // Top categories
      queryMany<Record<string, string>>(`
      SELECT c.id AS category_id, c.name AS name, SUM(oi.quantity) AS units, SUM(oi.total_price) AS revenue
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      JOIN products p ON p.id = oi.product_id
      JOIN categories c ON c.id = p.category_id
      WHERE o.created_at >= ${startExpr} AND ${SOLD}
      GROUP BY c.id, c.name ORDER BY revenue DESC LIMIT 6
    `),
      // Top brands
      queryMany<Record<string, string>>(`
      SELECT b.name AS name, SUM(oi.quantity) AS units, SUM(oi.total_price) AS revenue
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      JOIN products p ON p.id = oi.product_id
      JOIN brands b ON b.id = p.brand_id
      WHERE o.created_at >= ${startExpr} AND ${SOLD}
      GROUP BY b.name ORDER BY revenue DESC LIMIT 6
    `),
      // New vs returning customers in range (based on first-ever order date)
      queryOne<Record<string, string>>(`
      WITH firsts AS (
        SELECT user_id, MIN(created_at) AS first_order FROM orders WHERE user_id IS NOT NULL AND ${NOT_DRAFT} GROUP BY user_id
      ), in_range AS (
        SELECT DISTINCT o.user_id FROM orders o WHERE o.created_at >= ${startExpr} AND o.user_id IS NOT NULL AND o.status IS DISTINCT FROM 'draft'
      )
      SELECT
        COUNT(*) FILTER (WHERE f.first_order >= ${startExpr}) AS new_cust,
        COUNT(*) FILTER (WHERE f.first_order < ${startExpr}) AS returning_cust
      FROM in_range ir JOIN firsts f ON f.user_id = ir.user_id
    `),
      // Business vs consumer (by orders in range)
      queryOne<Record<string, string>>(`
      SELECT COUNT(*) FILTER (WHERE b2b) AS business,
             COUNT(*) FILTER (WHERE NOT b2b) AS consumer,
             COALESCE(SUM(total_amount) FILTER (WHERE b2b), 0) AS business_rev,
             COALESCE(SUM(total_amount) FILTER (WHERE NOT b2b), 0) AS consumer_rev
        FROM (SELECT o.total_amount, ${BUSINESS_ORDER_SQL} AS b2b
                FROM orders o WHERE o.created_at >= ${startExpr} AND o.payment_status = 'paid' AND o.status IS DISTINCT FROM 'draft') x
    `),
      // Inventory health (active products) + real stock value from variants/sub-variants
      queryOne<Record<string, string>>(`
      SELECT
        COUNT(*) FILTER (WHERE stock_status = 'In Stock') AS in_stock,
        COUNT(*) FILTER (WHERE stock_status = 'Low Stock') AS low_stock,
        COUNT(*) FILTER (WHERE stock_status = 'Out of Stock') AS out_of_stock,
        COALESCE((
          SELECT SUM(
            COALESCE(pv.inventory_quantity, 0) *
            COALESCE(${boughtAt('NULLIF(pv.cost_price,0)', { p: 'p2' })}, NULLIF(pv.price,0), NULLIF(p2.cost_price,0), NULLIF(p2.base_price,0), 0)
          )
          FROM product_variants pv
          JOIN products p2 ON p2.id = pv.product_id
          WHERE p2.is_active = true AND pv.is_active = true AND p2.is_digital = false
            AND NOT EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active = true)
        ), 0) +
        COALESCE((
          SELECT SUM(
            COALESCE(sv.inventory_quantity, 0) *
            COALESCE(NULLIF(sv.price,0), NULLIF(p3.cost_price,0), NULLIF(p3.base_price,0), 0)
          )
          FROM product_sub_variants sv
          JOIN product_variants pv2 ON pv2.id = sv.variant_id
          JOIN products p3 ON p3.id = pv2.product_id
          WHERE p3.is_active = true AND sv.is_active = true AND p3.is_digital = false
        ), 0) +
        COALESCE((
          SELECT SUM(
            COALESCE(inventory_quantity, 0) *
            COALESCE(${boughtAt('NULLIF(cost_price,0)', { p: 'products', v: null })}, NULLIF(base_price,0), 0)
          )
          FROM products
          WHERE is_active = true AND has_variants = false AND is_digital = false
        ), 0) AS stock_value
      FROM products WHERE is_active = true AND is_digital = false
    `),
      // Returns / RTO
      queryOne<Record<string, string>>(`
      SELECT
        (SELECT COUNT(*) FROM return_requests WHERE created_at >= ${startExpr}) AS total_returns,
        COUNT(*) FILTER (WHERE shipment_status IN ('rto_initiated','rto_in_transit','rto_out_for_return')) AS rto_in_transit,
        COUNT(*) FILTER (WHERE shipment_status = 'rto_delivered') AS rto_delivered
      FROM orders WHERE created_at >= ${startExpr} AND ${NOT_DRAFT}
    `),
      getDashboardInsights({ startExpr, prevStartExpr, prevEndExpr }, paidRevenue),
      // Previous-period trend, shifted forward by one period so each row lands on the current bucket it compares to.
      queryMany<Record<string, string>>(`
      SELECT ${name(later)} AS bucket,
             ${name(`MIN(${later} - ${onePeriod})`)} AS prev_bucket,
             COALESCE(SUM(total_amount) FILTER (WHERE payment_status = 'paid'), 0) AS revenue,
             COUNT(*) AS orders
      FROM orders WHERE created_at >= ${prevStartExpr} AND created_at < ${prevEndExpr} AND ${NOT_DRAFT}
      GROUP BY 1
    `),
      // Sessions and online paid orders per trend bucket, for the conversion sparkline (same formula as insights.conversion).
      queryMany<Record<string, string>>(`
      WITH s AS (
        SELECT ${cut('created_at')} AS bucket, COUNT(DISTINCT session_id) AS sessions
        FROM page_events WHERE created_at >= ${startExpr} GROUP BY 1
      ), o AS (
        SELECT ${cut('created_at')} AS bucket, COUNT(*) AS online_paid
        FROM orders WHERE created_at >= ${startExpr} AND payment_status = 'paid' AND COALESCE(source, 'online') = 'online' AND ${NOT_DRAFT}
        GROUP BY 1
      )
      SELECT ${name('COALESCE(s.bucket, o.bucket)')} AS bucket, COALESCE(s.sessions, 0) AS sessions, COALESCE(o.online_paid, 0) AS online_paid
      FROM s FULL JOIN o ON o.bucket = s.bucket
    `),
      // How far orders placed in the range got (each stage counts every order that reached it).
      queryOne<Record<string, string>>(`
      SELECT
        COUNT(*) AS placed,
        COUNT(*) FILTER (WHERE payment_status = 'paid') AS paid,
        COUNT(*) FILTER (WHERE shipped_at IS NOT NULL OR delivered_at IS NOT NULL OR ${fulfilledSql('')}) AS shipped,
        COUNT(*) FILTER (WHERE ${fulfilledSql('')}) AS delivered,
        COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled,
        COUNT(*) FILTER (WHERE status = 'returned' OR shipment_status = 'rto_delivered') AS returned
      FROM orders WHERE created_at >= ${startExpr} AND ${NOT_DRAFT}
    `),
    ])

  const rev = num(kpiRow?.rev),
    revPrev = num(kpiRow?.rev_prev)
  const ord = int(kpiRow?.ord),
    ordPrev = int(kpiRow?.ord_prev)
  const cust = int(kpiRow?.cust),
    custPrev = int(kpiRow?.cust_prev)
  // The average of the orders the revenue comes from: paid revenue over paid orders, as its curve and the orders overview.
  const paidOrd = int(kpiRow?.paid_ord),
    paidOrdPrev = int(kpiRow?.paid_ord_prev)
  const aov = paidOrd > 0 ? rev / paidOrd : 0
  const aovPrev = paidOrdPrev > 0 ? revPrev / paidOrdPrev : 0

  const prevByBucket = new Map((prevRows ?? []).map(r => [String(r.bucket), r]))
  const convByBucket = new Map((convRows ?? []).map(r => [String(r.bucket), r]))
  const series: DashboardSeries = {
    trendPrev: trendRows.map(r => {
      const p = prevByBucket.get(String(r.bucket))
      return { label: p ? String(p.prev_bucket) : '', revenue: num(p?.revenue), orders: int(p?.orders) }
    }),
    spark: {
      orders: trendRows.map(r => int(r.orders)),
      aov: trendRows.map(r => {
        const paid = int(r.paid_orders)
        return paid > 0 ? Math.round(num(r.revenue) / paid) : 0
      }),
      customers: trendRows.map(r => int(r.customers)),
      // online paid orders per 100 sessions; 0 for buckets with no tracked sessions
      conversion: trendRows.map(r => {
        const c = convByBucket.get(String(r.bucket))
        const sessions = int(c?.sessions)
        return sessions > 0 ? Number(((int(c?.online_paid) / sessions) * 100).toFixed(2)) : 0
      }),
    },
    flow: {
      placed: int(flowRow?.placed),
      paid: int(flowRow?.paid),
      shipped: int(flowRow?.shipped),
      delivered: int(flowRow?.delivered),
      cancelled: int(flowRow?.cancelled),
      returned: int(flowRow?.returned),
    },
  }

  return {
    range,
    rangeLabel: label,
    trendBucket: bucket,
    kpis: {
      revenue: rev,
      revenuePrev: revPrev,
      revenuePct: pctDelta(rev, revPrev),
      orders: ord,
      ordersPrev: ordPrev,
      ordersPct: pctDelta(ord, ordPrev),
      aov: Math.round(aov),
      aovPrev: Math.round(aovPrev),
      aovPct: pctDelta(aov, aovPrev),
      customers: cust,
      customersPrev: custPrev,
      customersPct: pctDelta(cust, custPrev),
    },
    trend: trendRows.map(r => {
      const revenue = num(r.revenue)
      const paidOrders = int(r.paid_orders)
      return {
        bucket: String(r.bucket),
        label: String(r.bucket),
        revenue,
        orders: int(r.orders),
        paidOrders,
        customers: int(r.customers),
        units: int(r.units),
        aov: paidOrders > 0 ? Math.round(revenue / paidOrders) : 0,
      }
    }),
    payment: {
      online: num(payRow?.online),
      cod: num(payRow?.cod),
      other: num(payRow?.other),
      codOutstanding: num(payRow?.cod_outstanding),
      codOutstandingCount: int(payRow?.cod_outstanding_count),
    },
    topCategories: topCats.map(c => ({
      id: c.category_id,
      name: c.name || 'Uncategorized',
      units: num(c.units),
      revenue: num(c.revenue),
    })),
    topBrands: topBrandsRows.map(b => ({ name: b.name || 'No brand', units: num(b.units), revenue: num(b.revenue) })),
    customerSplit: { newCustomers: int(custSplit?.new_cust), returningCustomers: int(custSplit?.returning_cust) },
    buyerSplit: {
      business: int(buyerRow?.business),
      consumer: int(buyerRow?.consumer),
      businessRevenue: num(buyerRow?.business_rev),
      consumerRevenue: num(buyerRow?.consumer_rev),
    },
    inventory: {
      inStock: int(invRow?.in_stock),
      lowStock: int(invRow?.low_stock),
      outOfStock: int(invRow?.out_of_stock),
      stockValue: num(invRow?.stock_value),
    },
    returns: {
      total: int(retRow?.total_returns),
      rtoInTransit: int(retRow?.rto_in_transit),
      rtoDelivered: int(retRow?.rto_delivered),
    },
    insights,
    ...series,
  }
}

// Monthly paid-revenue trend split by order source (last 12 months). Pivoted server-side into
// one continuous (zero-filled) points array per source, aligned to a shared months axis.
