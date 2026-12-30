import type { AdminTour } from './types'

export const draftsTour: AdminTour = {
  id: 'drafts',
  match: '/admin/drafts',
  version: 1,
  scope: 'dashboard:read',
  steps: [
    { title: 'drafts.1.title', body: 'drafts.1.body' },
    { target: 'drafts.asked', title: 'drafts.2.title', body: 'drafts.2.body', placement: 'bottom' },
    { target: 'drafts.sent', title: 'drafts.3.title', body: 'drafts.3.body', placement: 'bottom' },
    { target: 'drafts.held', title: 'drafts.4.title', body: 'drafts.4.body', placement: 'top' },
  ],
}

export const trafficTour: AdminTour = {
  id: 'traffic',
  match: '/admin/traffic',
  version: 1,
  scope: 'traffic:read',
  steps: [
    { title: 'traffic.1.title', body: 'traffic.1.body' },
    { target: 'traffic.tabs', title: 'traffic.2.title', body: 'traffic.2.body', placement: 'bottom' },
    { target: 'traffic.period', title: 'traffic.3.title', body: 'traffic.3.body', placement: 'bottom' },
    { target: 'traffic.report', title: 'traffic.4.title', body: 'traffic.4.body', placement: 'top' },
  ],
}
