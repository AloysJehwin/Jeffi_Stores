import type { AdminTour } from './types'

export const homeTour: AdminTour = {
  id: 'home',
  match: '/admin/home',
  version: 2,
  steps: [
    { title: 'home.1.title', body: 'home.1.body' },
    { target: 'home.brief', title: 'home.2.title', body: 'home.2.body', placement: 'bottom' },
    { target: 'home.agent', title: 'home.3.title', body: 'home.3.body', placement: 'right' },
    { target: 'home.chips', title: 'home.4.title', body: 'home.4.body', placement: 'right' },
    { target: 'home.needs', title: 'home.5.title', body: 'home.5.body', placement: 'top' },
    { target: 'home.jump', title: 'home.6.title', body: 'home.6.body', placement: 'top' },
  ],
}
