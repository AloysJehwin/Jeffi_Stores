import type { Surface } from './types'

// Code islands can draw store parts (cards, cart, checkout), so the store's words come along.
export const showcase: Surface = {
  namespaces: ['common', 'storefront.chrome', 'ui', 'showcase', 'storefront', 'checkout', 'account'],
  client: ['common', 'storefront.chrome', 'ui', 'showcase', 'storefront', 'checkout', 'account'],
}
