import type { AdminTour } from './types'

export const setupTour: AdminTour = {
  id: 'setup',
  match: '/admin/setup',
  version: 1,
  scope: 'setup_guide:read',
  steps: [
    { title: 'setup.1.title', body: 'setup.1.body' },
    { target: 'setup.progress', title: 'setup.2.title', body: 'setup.2.body', placement: 'bottom' },
    { target: 'setup.filters', title: 'setup.3.title', body: 'setup.3.body', placement: 'bottom' },
    { target: 'setup.steps', title: 'setup.4.title', body: 'setup.4.body', placement: 'top' },
  ],
}
