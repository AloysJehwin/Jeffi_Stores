import type { AdminTour } from './types'

export const googleAdsTour: AdminTour = {
  id: 'googleAds', match: '/admin/google-ads', version: 1, scope: 'google_ads:read',
  steps: [
    { title: 'googleAds.1.title', body: 'googleAds.1.body' },
    { target: 'googleAds.notConnected', title: 'googleAds.2.title', body: 'googleAds.2.body', placement: 'bottom' },
    { target: 'googleAds.connect', title: 'googleAds.3.title', body: 'googleAds.3.body', placement: 'left' },
    { target: 'googleAds.tabs', title: 'googleAds.4.title', body: 'googleAds.4.body', placement: 'bottom' },
    { target: 'googleAds.report', title: 'googleAds.5.title', body: 'googleAds.5.body', placement: 'top' },
    { target: 'googleAds.new', title: 'googleAds.6.title', body: 'googleAds.6.body', placement: 'left' },
  ],
}

export const merchantTour: AdminTour = {
  id: 'merchant', match: '/admin/merchant', version: 1, scope: 'merchant_sync:read',
  steps: [
    { title: 'merchant.1.title', body: 'merchant.1.body' },
    { target: 'merchant.notConnected', title: 'merchant.2.title', body: 'merchant.2.body', placement: 'bottom' },
    { target: 'merchant.connect', title: 'merchant.3.title', body: 'merchant.3.body', placement: 'left' },
    { target: 'merchant.tabs', title: 'merchant.4.title', body: 'merchant.4.body', placement: 'bottom' },
    { target: 'merchant.period', title: 'merchant.5.title', body: 'merchant.5.body', placement: 'bottom' },
    { target: 'merchant.report', title: 'merchant.6.title', body: 'merchant.6.body', placement: 'top' },
  ],
}

export const metaAdsTour: AdminTour = {
  id: 'metaAds', match: '/admin/meta-ads', version: 1, scope: 'meta_ads:read',
  steps: [
    { title: 'metaAds.1.title', body: 'metaAds.1.body' },
    { target: 'metaAds.notConnected', title: 'metaAds.2.title', body: 'metaAds.2.body', placement: 'bottom' },
    { target: 'metaAds.connect', title: 'metaAds.3.title', body: 'metaAds.3.body', placement: 'left' },
    { target: 'metaAds.tabs', title: 'metaAds.4.title', body: 'metaAds.4.body', placement: 'bottom' },
    { target: 'metaAds.report', title: 'metaAds.5.title', body: 'metaAds.5.body', placement: 'top' },
    { target: 'metaAds.new', title: 'metaAds.6.title', body: 'metaAds.6.body', placement: 'left' },
  ],
}

export const amazonAdsTour: AdminTour = {
  id: 'amazonAds', match: '/admin/amazon-ads', version: 1, scope: 'amazon_ads:read',
  steps: [
    { title: 'amazonAds.1.title', body: 'amazonAds.1.body' },
    { target: 'amazonAds.notConnected', title: 'amazonAds.2.title', body: 'amazonAds.2.body', placement: 'bottom' },
    { target: 'amazonAds.connect', title: 'amazonAds.3.title', body: 'amazonAds.3.body', placement: 'left' },
    { target: 'amazonAds.tabs', title: 'amazonAds.4.title', body: 'amazonAds.4.body', placement: 'bottom' },
    { target: 'amazonAds.report', title: 'amazonAds.5.title', body: 'amazonAds.5.body', placement: 'top' },
    { target: 'amazonAds.sync', title: 'amazonAds.6.title', body: 'amazonAds.6.body', placement: 'left' },
  ],
}

export const flipkartAdsTour: AdminTour = {
  id: 'flipkartAds', match: '/admin/flipkart-ads', version: 1, scope: 'flipkart_ads:read',
  steps: [
    { title: 'flipkartAds.1.title', body: 'flipkartAds.1.body' },
    { target: 'marketplaceAds.note', title: 'flipkartAds.2.title', body: 'flipkartAds.2.body', placement: 'bottom' },
    { target: 'marketplaceAds.portal', title: 'flipkartAds.3.title', body: 'flipkartAds.3.body', placement: 'left' },
    { target: 'marketplaceAds.create', title: 'flipkartAds.4.title', body: 'flipkartAds.4.body', placement: 'left' },
    { target: 'marketplaceAds.tabs', title: 'flipkartAds.5.title', body: 'flipkartAds.5.body', placement: 'bottom' },
    { target: 'marketplaceAds.import', title: 'flipkartAds.6.title', body: 'flipkartAds.6.body', placement: 'top' },
  ],
}

export const myntraAdsTour: AdminTour = {
  id: 'myntraAds', match: '/admin/myntra-ads', version: 1, scope: 'myntra_ads:read',
  steps: [
    { title: 'myntraAds.1.title', body: 'myntraAds.1.body' },
    { target: 'marketplaceAds.note', title: 'myntraAds.2.title', body: 'myntraAds.2.body', placement: 'bottom' },
    { target: 'marketplaceAds.portal', title: 'myntraAds.3.title', body: 'myntraAds.3.body', placement: 'left' },
    { target: 'marketplaceAds.tabs', title: 'myntraAds.4.title', body: 'myntraAds.4.body', placement: 'bottom' },
    { target: 'marketplaceAds.import', title: 'myntraAds.5.title', body: 'myntraAds.5.body', placement: 'top' },
  ],
}

export const ajioAdsTour: AdminTour = {
  id: 'ajioAds', match: '/admin/ajio-ads', version: 1, scope: 'ajio_ads:read',
  steps: [
    { title: 'ajioAds.1.title', body: 'ajioAds.1.body' },
    { target: 'marketplaceAds.note', title: 'ajioAds.2.title', body: 'ajioAds.2.body', placement: 'bottom' },
    { target: 'marketplaceAds.portal', title: 'ajioAds.3.title', body: 'ajioAds.3.body', placement: 'left' },
    { target: 'marketplaceAds.tabs', title: 'ajioAds.4.title', body: 'ajioAds.4.body', placement: 'bottom' },
    { target: 'marketplaceAds.import', title: 'ajioAds.5.title', body: 'ajioAds.5.body', placement: 'top' },
  ],
}
