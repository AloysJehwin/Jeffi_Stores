import type { Surface } from './types'

// admin.customers parts (AI buttons, channel panels, senders, templates) sit on most screens, so it goes whole.
export const admin: Surface = {
  namespaces: ['common', 'storefront.chrome', 'ui', 'storefront', 'admin.kit', 'admin.core', 'admin.commerce', 'admin.customers', 'admin.marketing', 'checkout', 'account'],
  client: [
    'common', 'storefront.chrome', 'ui', 'admin.kit', 'admin.core', 'admin.customers',
    'admin.marketing.insights', 'admin.marketing.enrichment', 'admin.marketing.googleDocs',
    'checkout.tracking', 'checkout.upi', 'checkout.pay',
  ],
}
