import type { AreaLayout, WidgetConfig } from './types'

// Starting points for a new dashboard. Names and descriptions live in admin.analytics templates.<key>.

let n = 0
const id = () => `t${(n++).toString(36)}`
const tile = (measure: string, extra: Partial<WidgetConfig> = {}): WidgetConfig => ({ id: id(), type: 'tile', w: 1, h: 1, series: [{ measure }], ...extra })
const chart = (type: WidgetConfig['type'], measures: string[], extra: Partial<WidgetConfig> = {}): WidgetConfig => ({
  id: id(),
  type,
  w: 2,
  h: 2,
  series: measures.map((measure) => ({ measure })),
  ...extra,
})

export interface DashboardTemplate {
  key: string
  layout: AreaLayout
}

export const TEMPLATES: DashboardTemplate[] = [
  { key: 'blank', layout: { v: 1, widgets: [] } },
  {
    key: 'sales',
    layout: {
      v: 1,
      widgets: [
        tile('orders.placed'),
        tile('orders.value'),
        tile('orders.aov'),
        tile('orders.paid_value'),
        chart('area', ['orders.value', 'orders.placed'], { w: 4, grain: 'auto' }),
        chart('donut', ['orders.value'], { dim: 'source' }),
        chart('hbar', ['lines.revenue'], { dim: 'product', limit: 10 }),
        chart('table', ['orders.placed', 'orders.value'], { dim: 'state', w: 4, limit: 10 }),
      ],
    },
  },
  {
    key: 'fulfilment',
    layout: {
      v: 1,
      widgets: [
        tile('orders.to_confirm'),
        tile('orders.to_ship'),
        tile('orders.dispatch_hours'),
        tile('orders.on_time_rate'),
        chart('line', ['orders.shipped', 'orders.delivered'], { w: 4 }),
        chart('hbar', ['orders.rto'], { dim: 'courier' }),
        chart('donut', ['orders.shipped'], { dim: 'courier' }),
      ],
    },
  },
  {
    key: 'customers',
    layout: {
      v: 1,
      widgets: [
        tile('customers.new'),
        tile('orders.buyers'),
        tile('orders.repeat_rate'),
        tile('customers.at_risk'),
        chart('bar', ['orders.new_buyers', 'orders.returning_buyers'], { w: 4 }),
        chart('donut', ['orders.buyers'], { dim: 'buyer_type' }),
        chart('hbar', ['orders.value'], { dim: 'cohort', limit: 12 }),
      ],
    },
  },
  {
    key: 'traffic',
    layout: {
      v: 1,
      widgets: [
        tile('traffic.sessions'),
        tile('traffic.visitors'),
        tile('traffic.conversion'),
        tile('search.no_result_rate'),
        chart('area', ['traffic.sessions'], { w: 4 }),
        chart('funnel', ['traffic.sessions', 'traffic.product_sessions', 'traffic.cart_sessions', 'traffic.checkout_sessions', 'traffic.order_sessions']),
        chart('hbar', ['traffic.sessions'], { dim: 'referrer' }),
      ],
    },
  },
  {
    key: 'marketing',
    layout: {
      v: 1,
      widgets: [
        tile('google_ads.spend'),
        tile('meta_ads.spend'),
        tile('coupons.discount'),
        tile('coupons.redemptions'),
        chart('line', ['google_ads.spend', 'meta_ads.spend'], { w: 4 }),
        chart('hbar', ['orders.placed'], { dim: 'utm_source' }),
        chart('table', ['coupons.redemptions', 'coupons.discount'], { dim: 'coupon' }),
      ],
    },
  },
  {
    key: 'finance',
    layout: {
      v: 1,
      widgets: [
        tile('payments.collected'),
        tile('refunds.amount'),
        tile('orders.cod_outstanding'),
        tile('expenses.amount'),
        chart('bar', ['payments.collected', 'refunds.amount'], { w: 4 }),
        chart('donut', ['payments.collected'], { dim: 'method' }),
        chart('line', ['lines.gross_profit'], {}),
      ],
    },
  },
  {
    key: 'inventory',
    layout: {
      v: 1,
      widgets: [
        tile('products.active'),
        tile('products.out_of_stock'),
        tile('products.low_stock'),
        tile('products.stock_value_cost'),
        chart('bar', ['moves.stock_in', 'moves.stock_out'], { w: 4 }),
        chart('hbar', ['products.stock_value_cost'], { dim: 'category' }),
        chart('table', ['purchases.count', 'purchases.value'], { dim: 'supplier' }),
      ],
    },
  },
  {
    key: 'pricing',
    layout: {
      v: 1,
      widgets: [
        tile('price_changes.raised'),
        tile('price_changes.lowered'),
        tile('price_changes.avg_change'),
        tile('price_changes.products'),
        chart('bar', ['price_changes.raised', 'price_changes.lowered'], { w: 4 }),
        chart('hbar', ['price_changes.count'], { dim: 'product', limit: 10 }),
        chart('donut', ['price_changes.count'], { dim: 'price_kind' }),
        tile('lines.piece_price'),
        tile('lines.margin'),
        tile('cost_changes.raised'),
        tile('cost_changes.avg_rise'),
        chart('line', ['lines.piece_price'], {}),
        chart('line', ['lines.margin'], {}),
        chart('table', ['cost_changes.raised', 'cost_changes.lowered', 'cost_changes.avg_rise'], { dim: 'supplier', w: 4 }),
      ],
    },
  },
  {
    key: 'growth',
    layout: {
      v: 1,
      widgets: [
        tile('lines.revenue'),
        tile('lines.pieces'),
        tile('lines.products_sold'),
        tile('products.added'),
        chart('area', ['lines.revenue'], { w: 4, compare: 'previous' }),
        chart('bar', ['lines.revenue'], { dim: 'category', split: true }),
        chart('hbar', ['lines.gross_profit'], { dim: 'product', limit: 10 }),
        chart('table', ['lines.revenue', 'lines.pieces', 'lines.piece_price'], { dim: 'product', w: 4, limit: 20, compare: 'previous' }),
        chart('hbar', ['views.views'], { dim: 'product', limit: 10 }),
        chart('hbar', ['lines.revenue'], { dim: 'brand', limit: 10 }),
      ],
    },
  },
]

export const templateByKey = (key: string) => TEMPLATES.find((t) => t.key === key)
