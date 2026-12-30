import type { FilterSpec } from '../types'
import type { AreaDefs, CardDef } from './types'

// Orders, the dashboard, packing, labels, scan, shipping, returns and replacements.

const LIST: CardDef = { page: 'list' }
const DERIVED: CardDef = { page: 'derived' }
const is = (dim: string, ...values: string[]): FilterSpec => ({ dim, op: 'is', values })

export const ORDERS_DEFS: AreaDefs = {
  'orders.overview.kpis': {
    i0: { m: 'orders.placed', list: '/admin/orders?tab=list' },
    i1: { m: 'orders.value' },
    i2: { m: 'orders.aov' },
    i3: { m: 'orders.paid_value', list: '/admin/orders?tab=list&payment_status=paid' },
    i4: { m: 'orders.cancel_rate', list: '/admin/orders?tab=list&status=cancelled' },
    i5: { m: 'orders.cod_share' },
    i6: { m: 'orders.shipped' },
    i7: { m: 'orders.dispatch_hours' },
    i8: { m: 'orders.delivered' },
    i9: { m: 'orders.transit_days' },
    i10: { m: 'orders.on_time_rate' },
    i11: { m: 'orders.rto_rate' },
  },
  'orders.overview.attention': { i0: LIST, i1: DERIVED },
  'orders.overview.trend': { i0: DERIVED },
  'orders.overview.charts': { i0: DERIVED, i1: { m: 'orders.value' }, i2: DERIVED },
  'orders.overview.states': { i0: LIST },

  // Every order the list's filters match (none: all to date).
  'orders.list.kpis': {
    i0: { m: 'orders.paid_total', list: '/admin/orders?tab=list&payment_status=paid' },
    i1: { m: 'orders.total', list: '/admin/orders?tab=list' },
    i2: { m: 'orders.to_confirm', list: '/admin/orders?tab=list&status=pending' },
    i3: { m: 'orders.total', f: [is('status', 'processing')], list: '/admin/orders?tab=list&status=processing' },
    i4: { m: 'orders.total', f: [is('status', 'delivered', 'granted')] },
  },
  'orders.list.trend': { i0: { m: 'orders.paid_revenue' } },

  // One warehouse's packing station, counted from its queue, holds and dispatch board.
  'orders.packing.overview.kpis': { toPack: DERIVED, onHold: DERIVED, packed: DERIVED, awaitingPickup: DERIVED, handedOver: DERIVED, cod: DERIVED },

  'packing_slips.overview.kpis': {
    to_pack: { m: 'orders.to_pack' },
    late: DERIVED,
    shipped_today: DERIVED,
    shipped: { m: 'orders.courier_shipped' },
    dispatch: { m: 'orders.courier_dispatch_hours' },
  },
  'packing_slips.overview.attention': { i0: LIST },

  'labels.overview.kpis': {
    batches: { m: 'batches.received' },
    serials: { m: 'serials.received' },
    expiring: { m: 'batches.expiring' },
    no_barcode: { m: 'products.no_barcode' },
  },
  'labels.overview.attention': { i0: LIST },

  'scan.overview.kpis': {
    scannable: { m: 'products.barcode_share' },
    in_stock: { m: 'serials.in_stock' },
    sold: { m: 'serials.sold' },
    returned: { m: 'serials.returned' },
  },
  'scan.overview.attention': { i0: LIST },

  'delhivery.overview.kpis': {
    i0: { m: 'orders.awb_shipments' },
    i1: { m: 'orders.awb_delivered' },
    i2: { m: 'orders.awb_in_transit' },
    i3: { m: 'orders.awb_ndr' },
    i4: { m: 'orders.awb_rto_rate' },
    i5: { m: 'orders.awb_transit_days' },
    i6: { m: 'orders.awb_on_time_rate' },
    i7: DERIVED,
    i8: DERIVED,
    i9: { m: 'orders.cod_collected' },
    i10: { m: 'orders.cod_remitted' },
    i11: { m: 'pickups.requests' },
  },
  'delhivery.overview.attention': { i0: LIST, i1: LIST },
  'delhivery.overview.trend': { i0: DERIVED },
  'delhivery.overview.zones': { i0: DERIVED },

  'returns.overview.kpis': {
    i0: { m: 'returns.requests' },
    i1: DERIVED,
    i2: { m: 'returns.value' },
    i3: { m: 'returns.refunded' },
    i4: { m: 'returns.resolution_days' },
    i5: { m: 'returns.open' },
  },
  'returns.overview.attention': { i0: LIST, i1: DERIVED },
  'returns.overview.trend': { i0: { m: 'returns.requests' } },
  'returns.overview.charts': { i0: { m: 'returns.requests' }, i1: DERIVED },
  'returns.overview.lists': { i0: LIST, i1: LIST },

  'replacements.overview.kpis': {
    i0: { m: 'replacements.requests' },
    i1: DERIVED,
    i2: { m: 'replacements.open' },
    i3: { m: 'replacements.approved' },
    i4: { m: 'replacements.resolution_days' },
  },
  'replacements.overview.charts': { i0: LIST, i1: { m: 'replacements.requests' } },

  'cash_sale.overview.kpis': {
    i0: DERIVED,
    i1: { m: 'cash_sales.value' },
    i2: { m: 'cash_sales.count' },
    i3: { m: 'cash_sales.avg_value' },
    i4: { m: 'cash_sales.per_day' },
    i5: { m: 'cash_sales.units' },
    i6: { m: 'cash_sales.tax_collected' },
    i7: DERIVED,
  },
  'cash_sale.overview.mix': { i0: LIST, i1: { m: 'cash_sales.value' } },
  'cash_sale.overview.trend': { i0: DERIVED },
  'cash_sale.overview.charts': { i0: DERIVED, i1: LIST },

  'dashboard.kpis': {
    i0: { m: 'orders.placed', list: '/admin/orders?tab=list' },
    i1: { m: 'orders.paid_aov' },
    i2: { m: 'orders.account_buyers' },
    i3: DERIVED,
  },
  'dashboard.quiet.kpis': { i0: DERIVED, i1: DERIVED, i2: DERIVED },
  'dashboard.revenue': { i0: { m: 'orders.paid_value' }, i1: DERIVED },
  'dashboard.fulfilment': { i0: DERIVED, i1: { m: 'orders.shipped' }, i2: DERIVED },
  'dashboard.funnel': { i0: { m: 'orders.placed' }, i1: DERIVED },
  'dashboard.top': { i0: { m: 'lines.revenue' }, i1: { m: 'lines.revenue' }, i2: DERIVED },
  'dashboard.lists': { i0: LIST, i1: LIST },
  'dashboard.stock': { i0: DERIVED, i1: DERIVED, i2: DERIVED },
  'dashboard.growth': { i0: DERIVED, i1: DERIVED, i2: DERIVED, i3: DERIVED },
  'dashboard.growth.charts': { i0: DERIVED, i1: DERIVED, i2: DERIVED },
  'dashboard.product': { i0: DERIVED, i1: LIST, i2: DERIVED, i3: DERIVED },
  'dashboard.attention': { tasks: LIST, attention: LIST },
}
