import type { Surface } from './types'

export const controller: Surface = {
  namespaces: [
    'common', 'storefront.chrome', 'ui', 'storefront', 'admin.kit', 'admin.adjust', 'admin.core', 'admin.commerce', 'admin.customers', 'admin.marketing', 'checkout', 'account',
    'controller.ecom', 'controller.console', 'controller.workflows', 'controller.api', 'controller.marketing',
  ],
  client: ['common', 'storefront.chrome', 'ui', 'admin.kit', 'admin.adjust', 'admin.commerce.shared', 'admin.marketing.insights'],
}
