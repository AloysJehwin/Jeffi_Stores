import type { AreaDefs, CardDef } from './types'

// Products, brands, categories, inventory, shelving, warehouses, Google Merchant, purchase orders and suppliers.

const LIST: CardDef = { page: 'list' }
const DERIVED: CardDef = { page: 'derived' }
const EXTERNAL: CardDef = { page: 'external' }

// Categories and brands share one overview (GroupOverview): totals worked out from each group's row.
const GROUP_KPIS: Record<string, CardDef> = {
  active_groups: DERIVED,
  active_products: DERIVED,
  stock_value: DERIVED,
  sales: DERIVED,
  empty: DERIVED,
  unused: DERIVED,
}

export const CATALOG_DEFS: AreaDefs = {
  'products.overview.kpis': {
    i0: { m: 'sold.sales' },
    i1: { m: 'sold.units' },
    i2: { m: 'views.views' },
    i3: { m: 'sold.margin' },
    i4: DERIVED,
    i5: DERIVED,
  },
  'products.overview.attention': { i0: LIST, i1: { m: 'sold.sales' } },
  'products.overview.health': { i0: DERIVED },
  'products.overview.top': { i0: LIST, i1: LIST },
  'products.overview.lists': { i0: LIST, i1: LIST },
  'products.overview.prices': { i0: LIST },

  // Every product the list's filters match (none: the whole catalogue, drafts left out).
  'products.list.kpis': {
    i0: DERIVED,
    i1: { m: 'products.total' },
    i2: { m: 'products.active' },
    i3: DERIVED,
    i4: DERIVED,
    i5: { m: 'products.inactive' },
  },
  'products.list.breakdown': { i0: DERIVED },

  // One product's page.
  'products.detail.analytics.kpis': { i3: DERIVED, i2: DERIVED, units: DERIVED, avg_price: DERIVED, customers: DERIVED, i0: DERIVED, i1: DERIVED, i4: DERIVED },
  'products.detail.analytics.profit': { profit: DERIVED, margin: DERIVED, cost: DERIVED, discount: DERIVED },
  'products.detail.analytics.price': { now: DERIVED, last: DERIVED, changes: DERIVED, range: DERIVED, got: DERIVED },
  'products.detail.analytics.price_cards': { sales: DERIVED, effects: LIST, margin: DERIVED },
  'products.detail.analytics.stock': { on_hand: DERIVED, days: DERIVED, sold: DERIVED, value: DERIVED },
  'products.detail.analytics.after': { returns: DERIVED, rating: DERIVED, wishlists: DERIVED },
  'products.detail.analytics.traffic': { i0: DERIVED },
  'products.detail.analytics.funnel': { funnel: DERIVED },
  'products.barcodes.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED },

  'brands.list.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED },
  'brands.detail.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED },
  'brands.overview.kpis': GROUP_KPIS,
  'brands.overview.attention': { i0: LIST, i1: LIST },
  'categories.list.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED },
  'categories.detail.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED },
  'categories.overview.kpis': GROUP_KPIS,
  'categories.overview.attention': { i0: LIST, i1: LIST },

  'inventory.overview.kpis': {
    i0: DERIVED,
    i1: DERIVED,
    i2: DERIVED,
    i3: DERIVED,
    i4: { m: 'purchases.open' },
    i5: { m: 'purchases.overdue' },
  },
  'inventory.overview.kpis_2': {
    i0: DERIVED,
    i1: DERIVED,
    i2: DERIVED,
    i3: DERIVED,
    i4: { m: 'moves.stock_in' },
    i5: { m: 'moves.stock_out' },
  },
  'inventory.overview.attention': { i0: LIST },
  'inventory.overview.reorder': { i0: LIST },
  'inventory.overview.charts': { i0: DERIVED, i1: LIST },
  'inventory.overview.trends': { i0: DERIVED, i1: DERIVED },
  'inventory.overview.lists': { i0: LIST, i1: LIST },
  'inventory.overview.recent': { i0: LIST },
  'inventory.valuation.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED },

  'shelving.overview.kpis': { locations: DERIVED, utilisation: DERIVED, shelved: DERIVED, unshelved: DERIVED, moves: DERIVED, units: DERIVED },
  'shelving.overview.attention': { i0: LIST },
  'warehouses.overview.kpis': { routed: DERIVED, unassigned: DERIVED, differs: DERIVED, failed: DERIVED, unrouted: DERIVED, pickups: DERIVED },
  'warehouses.overview.attention': { i0: LIST },

  // Google Merchant Center: figures of Google's own reports and product statuses.
  'merchant.products.kpis': { i0: EXTERNAL, i1: EXTERNAL, i2: EXTERNAL, i3: EXTERNAL },
  'merchant.reports.kpis': { i0: EXTERNAL, i1: EXTERNAL, i2: EXTERNAL, i3: EXTERNAL, i4: EXTERNAL, i5: EXTERNAL },
  'merchant.reports.trend': { i0: EXTERNAL },

  'purchase_orders.overview.kpis': {
    raised: { m: 'purchases.raised_value' },
    received: { m: 'receipts.value' },
    avg: { m: 'purchases.raised_avg' },
    open: { m: 'purchases.open' },
    overdue: { m: 'purchases.overdue' },
    partial: { m: 'purchases.open', f: [{ dim: 'status', op: 'is', values: ['partial'] }] },
    on_time: DERIVED,
    payables: DERIVED,
  },
  'purchase_orders.overview.attention': { i0: LIST },
  'purchase_orders.overview.trend': { i0: DERIVED },
  'purchase_orders.overview.charts': { i0: { m: 'purchases.open_value' }, i1: { m: 'purchases.raised_value' } },
  'purchase_orders.overview.lists': { i0: LIST, i1: LIST },
  'purchase_orders.overview.reorder': { i0: LIST },
  // One purchase order's totals.
  'purchase_orders.list.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED },
  'purchase_orders.list.kpis_2': { i0: { m: 'purchases.open' }, i1: { m: 'purchases.open_value' } },

  'suppliers.overview.kpis': {
    received: { m: 'receipts.value' },
    raised: { m: 'purchases.raised_value' },
    paid: DERIVED,
    open: DERIVED,
    on_time: DERIVED,
    lead: DERIVED,
    payables: DERIVED,
    suppliers: { m: 'suppliers.active' },
  },
  'suppliers.overview.attention': { i0: LIST },
  'suppliers.overview.trend': { i0: DERIVED },
  'suppliers.overview.lists': { i0: LIST, i1: LIST },
}
