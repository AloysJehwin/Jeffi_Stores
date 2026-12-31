import type { Surface } from './types'

// admin.customers parts (AI buttons, channel panels, senders, templates) sit on most screens, so it goes whole.
export const admin: Surface = {
  namespaces: ['common', 'storefront.chrome', 'ui', 'storefront', 'admin.kit', 'admin.core', 'admin.commerce', 'admin.customers', 'admin.marketing', 'admin.api', 'admin.content', 'admin.warehouses', 'admin.packing', 'admin.tours', 'admin.tasks', 'admin.analytics', 'admin.adjust', 'checkout', 'account'],
  client: [
    'common', 'storefront.chrome', 'ui', 'admin.kit', 'admin.core', 'admin.tours', 'admin.commerce.shared', 'admin.commerce.products.view.units', 'admin.commerce.scan.abroad', 'admin.customers', 'admin.content',
    // The product window and the scan pop-up open on every page: a selling unit in words, its price and what it holds.
    'admin.commerce.unitWords', 'admin.commerce.unitRules.perUnit', 'admin.commerce.units.noneConfigured', 'admin.commerce.products.abroad.fromPrice', 'admin.commerce.products.view.sections.sellingUnits',
    // Customisable KPI rows and charts are on most pages; their editor names every metric.
    'admin.analytics', 'admin.adjust',
    // Create task sits beside Share on record pages: its form and the labels it shows.
    'admin.tasks.create', 'admin.tasks.type', 'admin.tasks.priority', 'admin.tasks.people', 'admin.tasks.project',
    'admin.marketing.insights', 'admin.marketing.enrichment', 'admin.marketing.googleDocs',
    'admin.marketing.marketplace.marketStatus', 'admin.marketing.marketplace.returnStatus', 'admin.marketing.marketplace.countdown',
    'checkout.tracking', 'checkout.upi', 'checkout.pay',
    // Manual payment methods: type names and payee labels on Site Controls and in the proof queue.
    'checkout.manualPay',
  ],
}
