import type { AdminTour } from './types'

export const ordersTour: AdminTour = {
  id: 'orders',
  match: '/admin/orders',
  version: 2,
  scope: 'orders:read',
  steps: [
    { title: 'orders.1.title', body: 'orders.1.body' },
    { target: 'orders.tabs', title: 'orders.2.title', body: 'orders.2.body', placement: 'bottom' },
    { target: 'orders.overview', title: 'orders.3.title', body: 'orders.3.body', placement: 'top' },
    { target: 'orders.filters', title: 'orders.4.title', body: 'orders.4.body', placement: 'bottom' },
    { target: 'orders.table', title: 'orders.5.title', body: 'orders.5.body', placement: 'top' },
  ],
}
