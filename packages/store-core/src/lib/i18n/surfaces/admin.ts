import type { Surface } from './types'

// admin.customers parts (AI buttons, channel panels, senders, templates) sit on most screens, so it goes whole.
export const admin: Surface = {
  namespaces: ['common', 'storefront.chrome', 'ui', 'storefront', 'admin.kit', 'admin.core', 'admin.commerce', 'admin.customers', 'admin.marketing', 'admin.api', 'admin.content', 'admin.warehouses', 'admin.packing', 'admin.tours', 'checkout', 'account'],
  client: [
    'common', 'storefront.chrome', 'ui', 'admin.kit', 'admin.core', 'admin.tours', 'admin.commerce.shared', 'admin.customers', 'admin.content',
    'admin.marketing.insights', 'admin.marketing.enrichment', 'admin.marketing.googleDocs',
    'admin.marketing.marketplace.marketStatus', 'admin.marketing.marketplace.returnStatus', 'admin.marketing.marketplace.countdown',
    'checkout.tracking', 'checkout.upi', 'checkout.pay',
  ],
}
