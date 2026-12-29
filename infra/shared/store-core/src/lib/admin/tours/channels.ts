import type { AdminTour } from './types'

export const amazonTour: AdminTour = {
  id: 'amazon',
  match: '/admin/amazon',
  version: 1,
  scope: 'amazon:read',
  steps: [
    { title: 'amazon.1.title', body: 'amazon.1.body' },
    { target: 'amazon.connect', title: 'amazon.2.title', body: 'amazon.2.body', placement: 'bottom' },
    { target: 'amazon.tabs', title: 'amazon.3.title', body: 'amazon.3.body', placement: 'bottom' },
    { target: 'amazon.content', title: 'amazon.4.title', body: 'amazon.4.body', placement: 'top' },
    { target: 'amazon.refresh', title: 'amazon.5.title', body: 'amazon.5.body', placement: 'bottom', mobile: false },
  ],
}

export const flipkartTour: AdminTour = {
  id: 'flipkart',
  match: '/admin/flipkart',
  version: 1,
  scope: 'flipkart:read',
  steps: [
    { title: 'flipkart.1.title', body: 'flipkart.1.body' },
    { target: 'flipkart.tabs', title: 'flipkart.2.title', body: 'flipkart.2.body', placement: 'bottom' },
    { target: 'flipkart.content', title: 'flipkart.3.title', body: 'flipkart.3.body', placement: 'top' },
    { target: 'flipkart.connect', title: 'flipkart.4.title', body: 'flipkart.4.body', placement: 'bottom' },
  ],
}

export const myntraTour: AdminTour = {
  id: 'myntra',
  match: '/admin/myntra',
  version: 1,
  scope: 'myntra:read',
  steps: [
    { title: 'myntra.1.title', body: 'myntra.1.body' },
    { target: 'myntra.tabs', title: 'myntra.2.title', body: 'myntra.2.body', placement: 'bottom' },
    { target: 'myntra.content', title: 'myntra.3.title', body: 'myntra.3.body', placement: 'top' },
    { target: 'myntra.connect', title: 'myntra.4.title', body: 'myntra.4.body', placement: 'bottom' },
  ],
}

export const ajioTour: AdminTour = {
  id: 'ajio',
  match: '/admin/ajio',
  version: 1,
  scope: 'ajio:read',
  steps: [
    { title: 'ajio.1.title', body: 'ajio.1.body' },
    { target: 'ajio.tabs', title: 'ajio.2.title', body: 'ajio.2.body', placement: 'bottom' },
    { target: 'ajio.content', title: 'ajio.3.title', body: 'ajio.3.body', placement: 'top' },
    { target: 'ajio.connect', title: 'ajio.4.title', body: 'ajio.4.body', placement: 'bottom' },
  ],
}
