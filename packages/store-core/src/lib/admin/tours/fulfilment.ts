import type { AdminTour } from './types'

export const packingTour: AdminTour = {
  id: 'packing',
  match: '/admin/orders/packing',
  version: 1,
  scope: 'packing:read',
  steps: [
    { title: 'packing.1.title', body: 'packing.1.body' },
    { target: 'packing.warehouse', title: 'packing.2.title', body: 'packing.2.body', placement: 'bottom' },
    { target: 'packing.tabs', title: 'packing.3.title', body: 'packing.3.body', placement: 'bottom' },
    { target: 'packing.work', title: 'packing.4.title', body: 'packing.4.body', placement: 'top' },
    { target: 'packing.scan', title: 'packing.5.title', body: 'packing.5.body', placement: 'bottom' },
  ],
}

export const quickScanTour: AdminTour = {
  id: 'quickScan',
  match: '/admin/scan',
  version: 1,
  scope: 'quick_scan:read',
  steps: [
    { title: 'quickScan.1.title', body: 'quickScan.1.body' },
    { target: 'scan.tabs', title: 'quickScan.2.title', body: 'quickScan.2.body', placement: 'bottom' },
    { target: 'scan.manual', title: 'quickScan.3.title', body: 'quickScan.3.body', placement: 'top' },
    { target: 'scan.start', title: 'quickScan.4.title', body: 'quickScan.4.body', placement: 'top' },
  ],
}

export const subscriptionsTour: AdminTour = {
  id: 'subscriptions',
  match: '/admin/subscriptions',
  version: 1,
  scope: 'subscriptions:read',
  steps: [
    { title: 'subscriptions.1.title', body: 'subscriptions.1.body' },
    { target: 'subscriptions.tabs', title: 'subscriptions.2.title', body: 'subscriptions.2.body', placement: 'bottom' },
    { target: 'subscriptions.overview', title: 'subscriptions.3.title', body: 'subscriptions.3.body', placement: 'top' },
    { target: 'subscriptions.kpis', title: 'subscriptions.4.title', body: 'subscriptions.4.body', placement: 'bottom' },
    { target: 'subscriptions.filters', title: 'subscriptions.5.title', body: 'subscriptions.5.body', placement: 'bottom' },
    { target: 'subscriptions.table', title: 'subscriptions.6.title', body: 'subscriptions.6.body', placement: 'top' },
  ],
}

export const returnsTour: AdminTour = {
  id: 'returns',
  match: '/admin/returns',
  version: 1,
  scope: 'returns:read',
  steps: [
    { title: 'returns.1.title', body: 'returns.1.body' },
    { target: 'returns.tabs', title: 'returns.2.title', body: 'returns.2.body', placement: 'bottom' },
    { target: 'returns.overview', title: 'returns.3.title', body: 'returns.3.body', placement: 'top' },
    { target: 'returns.buckets', title: 'returns.4.title', body: 'returns.4.body', placement: 'bottom' },
    { target: 'returns.filters', title: 'returns.5.title', body: 'returns.5.body', placement: 'bottom' },
    { target: 'returns.list', title: 'returns.6.title', body: 'returns.6.body', placement: 'top' },
  ],
}

export const replacementsTour: AdminTour = {
  id: 'replacements',
  match: '/admin/replacements',
  version: 1,
  scope: 'replacements:read',
  steps: [
    { title: 'replacements.1.title', body: 'replacements.1.body' },
    { target: 'replacements.tabs', title: 'replacements.2.title', body: 'replacements.2.body', placement: 'bottom' },
    { target: 'replacements.overview', title: 'replacements.3.title', body: 'replacements.3.body', placement: 'top' },
    { target: 'replacements.buckets', title: 'replacements.4.title', body: 'replacements.4.body', placement: 'bottom' },
    { target: 'replacements.filters', title: 'replacements.5.title', body: 'replacements.5.body', placement: 'bottom' },
    { target: 'replacements.list', title: 'replacements.6.title', body: 'replacements.6.body', placement: 'top' },
  ],
}

export const delhiveryTour: AdminTour = {
  id: 'delhivery',
  match: '/admin/delhivery',
  version: 1,
  scope: 'delhivery:read',
  steps: [
    { title: 'delhivery.1.title', body: 'delhivery.1.body' },
    { target: 'delhivery.tabs', title: 'delhivery.2.title', body: 'delhivery.2.body', placement: 'bottom' },
    { target: 'delhivery.overview', title: 'delhivery.3.title', body: 'delhivery.3.body', placement: 'top' },
    { target: 'delhivery.eligible', title: 'delhivery.4.title', body: 'delhivery.4.body', placement: 'top' },
    { target: 'delhivery.request', title: 'delhivery.5.title', body: 'delhivery.5.body', placement: 'top' },
  ],
}

export const packingSlipsTour: AdminTour = {
  id: 'packingSlips',
  match: '/admin/packing-slips',
  version: 1,
  scope: 'packing_slips:read',
  steps: [
    { title: 'packingSlips.1.title', body: 'packingSlips.1.body' },
    { target: 'packingSlips.tabs', title: 'packingSlips.2.title', body: 'packingSlips.2.body', placement: 'bottom' },
    { target: 'packingSlips.overview', title: 'packingSlips.3.title', body: 'packingSlips.3.body', placement: 'top' },
    { target: 'packingSlips.filters', title: 'packingSlips.4.title', body: 'packingSlips.4.body', placement: 'bottom' },
    { target: 'packingSlips.documents', title: 'packingSlips.5.title', body: 'packingSlips.5.body', placement: 'bottom' },
    { target: 'packingSlips.orders', title: 'packingSlips.6.title', body: 'packingSlips.6.body', placement: 'top' },
  ],
}

export const labelsTour: AdminTour = {
  id: 'labels',
  match: '/admin/labels',
  version: 1,
  scope: 'labels:read',
  steps: [
    { title: 'labels.1.title', body: 'labels.1.body' },
    { target: 'labels.tabs', title: 'labels.2.title', body: 'labels.2.body', placement: 'bottom' },
    { target: 'labels.overview', title: 'labels.3.title', body: 'labels.3.body', placement: 'top' },
    { target: 'labels.size', title: 'labels.4.title', body: 'labels.4.body', placement: 'bottom' },
    { target: 'labels.pick', title: 'labels.5.title', body: 'labels.5.body', placement: 'top' },
    { target: 'labels.output', title: 'labels.6.title', body: 'labels.6.body', placement: 'top' },
  ],
}

export const orderDetailTour: AdminTour = {
  id: 'orderDetail',
  match: /^\/admin\/orders\/[^/]+\/view$/,
  version: 1,
  scope: 'orders:read',
  steps: [
    { title: 'orderDetail.1.title', body: 'orderDetail.1.body' },
    { target: 'orderDetail.documents', title: 'orderDetail.2.title', body: 'orderDetail.2.body', placement: 'bottom' },
    { target: 'orderDetail.items', title: 'orderDetail.3.title', body: 'orderDetail.3.body', placement: 'top' },
    { target: 'orderDetail.customer', title: 'orderDetail.4.title', body: 'orderDetail.4.body', placement: 'left' },
    { target: 'orderDetail.payment', title: 'orderDetail.5.title', body: 'orderDetail.5.body', placement: 'left' },
    { target: 'orderDetail.status', title: 'orderDetail.6.title', body: 'orderDetail.6.body', placement: 'top' },
  ],
}
