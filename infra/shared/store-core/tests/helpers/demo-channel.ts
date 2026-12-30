// Made-up sales channels of the tests, the pattern a new marketplace copies. Import this file before anything else:
// modules that read the description at load (scopes, jobs, menus) then know them too.
import { registerSalesChannel, type SalesChannelSpec } from '@/lib/marketplace/channels'

const COMMON = {
  connection: 'api',
  brandApproval: true,
  subOptions: true,
  couriers: ['marketplace', 'self'],
  orders: ['push', 'poll'],
  tabs: ['overview', 'orders', 'returns', 'listings', 'brands', 'inventory', 'settlements', 'alerts', 'changes', 'runs'],
  plans: ['pro', 'enterprise'],
} as const

/** Sells everywhere, like a marketplace abroad. */
export const DEMO: SalesChannelSpec = {
  ...COMMON,
  id: 'demo',
  name: 'Demo Market',
  orderPrefix: 'DMO',
  provider: 'demo_seller',
  countries: 'all',
  mark: { letters: 'D', color: '#4B5563' },
  orderUrl: 'https://sell.demo.example/orders/{orderId}',
}

/** Offered to stores in India only. */
export const DEMO_IN: SalesChannelSpec = {
  ...COMMON,
  id: 'demo_in',
  name: 'Demo Bazaar',
  orderPrefix: 'DMI',
  provider: 'demo_in_seller',
  countries: 'IN',
  mark: { letters: 'DB', color: '#0F766E' },
}

registerSalesChannel(DEMO)
registerSalesChannel(DEMO_IN)
