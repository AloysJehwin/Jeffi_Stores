import type { AdminTour } from './types'

export const dashboardTour: AdminTour = {
  id: 'dashboard',
  match: '/admin/dashboard',
  version: 1,
  scope: 'dashboard:read',
  steps: [
    { title: 'dashboard.1.title', body: 'dashboard.1.body' },
    { target: 'dashboard.kpis', title: 'dashboard.2.title', body: 'dashboard.2.body', placement: 'bottom' },
    { target: 'dashboard.setup', title: 'dashboard.3.title', body: 'dashboard.3.body', placement: 'bottom' },
    { target: 'dashboard.revenue', title: 'dashboard.4.title', body: 'dashboard.4.body', placement: 'top' },
    { target: 'dashboard.attention', title: 'dashboard.5.title', body: 'dashboard.5.body', placement: 'top' },
    { target: 'dashboard.quick', title: 'dashboard.6.title', body: 'dashboard.6.body', placement: 'bottom' },
  ],
}
