import type { Surface } from './types'

export const controller: Surface = {
  namespaces: [
    'common', 'storefront.chrome', 'ui', 'storefront', 'admin.kit', 'admin.core', 'admin.commerce', 'admin.customers', 'admin.marketing', 'checkout', 'account',
    'controller.ecom', 'controller.console', 'controller.workflows', 'controller.api', 'controller.marketing',
  ],
  client: ['common', 'storefront.chrome', 'ui', 'admin.kit', 'admin.commerce.shared', 'admin.marketing.insights'],
}
