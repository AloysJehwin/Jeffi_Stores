import { queryOne, queryMany } from '@/lib/shared/db'
import { inPeriod, stockFigures, sumProfit, sumSales, type SaleSums } from '@/lib/catalog/product-insights-shared'
import { PAID, priceBlock, priceLines, productAfterSale, productBuyers, productItems, productStock, productVisits, variantRows, type Visits } from '@/lib/catalog/product-insights'
import { productSales } from '@/lib/catalog/product-insights-sales'
import { round2 } from '@/lib/catalog/gst'
import { orderItemPiecesSql } from '@/lib/orders/unit-conversion'
import { inIst, istDay, num } from '@/lib/overviews/catalog'
import { addDays, previousPeriod } from '@/lib/overview/period'

export interface AnalyticsAccess {
  /** Profit, margins and what the goods cost (financial:read). */
  money?: boolean
  /** Stock and supplier prices (inventory:read). */
  stock?: boolean
}

const pct1 = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0)

const totalsOf = (v: Visits, s: SaleSums) => ({
  ...v,
  orders: s.orders,
  revenue: s.revenue,
  quantitySold: s.units,
  avgPrice: s.avgPrice,
  conversionRate: pct1(s.orders, v.views),
  // An order empties its cart: what was ever in one is the carts still standing and the orders.
  cartConversionRate: pct1(s.orders, v.cartAdds + s.orders),
  revenuePerView: v.views > 0 ? round2(s.revenue / v.views) : 0,
})

/**
 * The analysis page of one product: the store's last `days` days, today included, against as many before them. Without
 * `see` nothing of profit, cost or stock is read. `item` is the option whose prices are followed (default: what sold most).
 */
export async function getProductAnalyticsData(productId: string, days: number, see: AnalyticsAccess = {}, item?: string | null) {
  const product = await queryOne<{
    id: string
    name: string
    sku: string
    slug: string
    brand_name: string | null
    inventory_quantity: number | null
    base_price: string
    today: string
    zone: string
    currency: string
    suppliers: string[] | null
  }>(
    `SELECT p.id, p.name, p.sku, p.slug, b.name AS brand_name, p.base_price,
            CASE WHEN p.has_variants THEN (
              SELECT SUM(COALESCE((SELECT SUM(s.inventory_quantity) FROM product_sub_variants s WHERE s.variant_id = v.id AND s.is_active), v.inventory_quantity))
                FROM product_variants v WHERE v.product_id = p.id AND v.is_active) ELSE p.inventory_quantity END AS inventory_quantity,
            to_char(${istDay('now()')}, 'YYYY-MM-DD') AS today, public.store_tz() AS zone, public.store_currency() AS currency,
            ARRAY(SELECT ps.supplier_id::text FROM product_suppliers ps WHERE ps.product_id = p.id AND ps.is_active AND ps.removed_at IS NULL
                   GROUP BY ps.supplier_id ORDER BY bool_or(ps.is_preferred) DESC, MAX(ps.created_at) DESC) AS suppliers
     FROM products p LEFT JOIN brands b ON b.id = p.brand_id
     WHERE p.id = $1`,
    [productId]
  )
  if (!product) return null

  const money = !!see.money
  const cur = { from: addDays(product.today, 1 - days), to: product.today }
  const prev = previousPeriod(cur)
  const params: [string, string, string, string] = [productId, cur.from, cur.to, prev.from]

  const [sales, items, lines, visits, buyers, after, stock, daily, referrers, recentBuyers] = await Promise.all([
    productSales(params, money),
    productItems(productId),
    priceLines(productId, { cost: money, suppliers: !!see.stock }),
    productVisits(params),
    productBuyers(params),
    productAfterSale(params),
    see.stock ? productStock(productId) : null,
    queryMany<{ date: string; views: string; carts: string; orders: string }>(
      `SELECT to_char(d.day, 'YYYY-MM-DD') AS date, COALESCE(v.n, 0) AS views, COALESCE(c.n, 0) AS carts, COALESCE(s.n, 0) AS orders
         FROM generate_series($2::date::timestamp, $3::date::timestamp, interval '1 day') AS d(day)
         LEFT JOIN (SELECT ${istDay('created_at')} AS day, COUNT(*) AS n FROM product_views
                     WHERE product_id = $1 AND ${inIst('created_at', 2, 3)} GROUP BY 1) v ON v.day = d.day::date
         LEFT JOIN (SELECT ${istDay('created_at')} AS day, COUNT(*) AS n FROM cart_items
                     WHERE product_id = $1 AND ${inIst('created_at', 2, 3)} GROUP BY 1) c ON c.day = d.day::date
         LEFT JOIN (SELECT ${istDay('o.created_at')} AS day, COUNT(DISTINCT o.id) AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id
                     WHERE oi.product_id = $1 AND ${PAID} AND ${inIst('o.created_at', 2, 3)} GROUP BY 1) s ON s.day = d.day::date
        ORDER BY d.day`,
      [productId, cur.from, cur.to]
    ),
    queryMany<{ referrer: string; sessions: string }>(
      `SELECT COALESCE(NULLIF(pe.referrer, ''), 'Direct') AS referrer, COUNT(DISTINCT pe.session_id) AS sessions
         FROM page_events pe
        WHERE pe.path LIKE $1 AND ${inIst('pe.created_at', 2, 3)}
        GROUP BY 1 ORDER BY sessions DESC LIMIT 8`,
      [`/products/${product.slug}%`, cur.from, cur.to]
    ).catch(() => [] as { referrer: string; sessions: string }[]),
    queryMany<{ order_number: string; created_at: string; quantity: string; total_price: string; customer_name: string }>(
      `SELECT o.order_number, o.created_at, ${orderItemPiecesSql('oi')} AS quantity, oi.total_price, o.customer_name
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
        WHERE oi.product_id = $1 AND ${PAID}
        ORDER BY o.created_at DESC LIMIT 10`,
      [productId]
    ),
  ])

  const now = sales.filter(inPeriod(cur))
  const before = sales.filter(inPeriod(prev))
  const sums = sumSales(now)
  return {
    product: {
      id: product.id,
      name: product.name,
      sku: product.sku,
      slug: product.slug,
      brandName: product.brand_name,
      stock: Number(product.inventory_quantity) || 0,
      basePrice: parseFloat(product.base_price),
    },
    days,
    period: cur,
    previous: prev,
    totals: { ...totalsOf(visits.cur, sums), activeCarts: visits.activeCarts },
    before: totalsOf(visits.prev, sumSales(before)),
    customers: { ...buyers.cur, before: buyers.prev },
    profit: money ? { now: sumProfit(now), before: sumProfit(before) } : null,
    price: priceBlock({ items, lines, sales, item, cur, prev, zone: product.zone, currency: product.currency, suppliers: product.suppliers ?? [], money }),
    stock: stock && stockFigures(stock, sums.units, days),
    after,
    timeSeries: daily.map(r => ({ date: r.date, views: num(r.views), carts: num(r.carts), orders: num(r.orders) })),
    referrers: referrers.map(r => ({ referrer: r.referrer, sessions: num(r.sessions) })),
    recentBuyers: recentBuyers.map(r => ({
      orderNumber: r.order_number,
      createdAt: new Date(r.created_at).toISOString(),
      quantity: num(r.quantity),
      total: num(r.total_price),
      customerName: r.customer_name,
    })),
    variantBreakdown: variantRows(items, lines, sales, cur, money),
  }
}

export type ProductAnalytics = NonNullable<Awaited<ReturnType<typeof getProductAnalyticsData>>>
