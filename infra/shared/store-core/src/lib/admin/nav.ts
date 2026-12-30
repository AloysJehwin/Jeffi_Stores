import { hasScope, isPlanLocked, isStoreOwner, roleMayHold } from '@/lib/auth/scopes'
import { visibleSettingsHubTabs } from '@/lib/admin/settings-hub'
import type { StoreRegion } from '@/lib/region/store-region'
import { channelPagePath, channelScopes, type SalesChannelSpec } from '@/lib/marketplace/channels'

// The admin sidebar, and the pages the global search starts from (lib/admin/search/registry.ts).
export interface AdminNavLink {
  href: string
  label: string
  scope: string
  group?: string
  bottom?: boolean
  exactMatch?: boolean
  matchPaths?: string[]
  /** Left out for holders of this scope, who reach the page from the screen it opens. */
  unlessScope?: string
  /** For stores in India only, where no India-only scope already hides it (lib/region/country-policy). */
  indiaOnly?: true
  /** For stores outside India only: Indian stores ship with their carriers (no region reads India). */
  abroadOnly?: true
  /** The store owner's alone: no team member and no controller session sees it, whatever the scopes. */
  ownerOnly?: true
  /** The role would see it, but the store's plan doesn't include it: shown with a lock (AdminLayout sets it). */
  locked?: boolean
  /** A live count shown beside the link (components/admin/NavBadge). */
  badge?: 'whatsapp'
  /** Set on translated copies (lib/admin/nav-i18n): the English label for the icon, the shown group name and caption. */
  iconKey?: string
  groupLabel?: string
  groupShort?: string
}

/** Collapsed-sidebar captions (the expanded sidebar shows the full group name). */
const GROUP_SHORT: Record<string, string> = {
  Overview: 'Ovw',
  'Orders & fulfilment': 'Ord',
  Catalog: 'Cat',
  Inventory: 'Inv',
  Customers: 'Cus',
  Conversations: 'Chat',
  Marketing: 'Mkt',
  Advertising: 'Ads',
  'Sales channels': 'Chn',
  Finance: 'Fin',
  'AI assistant': 'AI',
  'Online store': 'Web',
  'Team & settings': 'Set',
  // The controller's groups (controller-service/src/lib/controller-nav.ts).
  Stores: 'Str',
  'Billing & pricing': 'Bill',
  Workflows: 'Flow',
  Providers: 'Prov',
  Infrastructure: 'Infra',
  'Team & access': 'Team',
}

export function groupShortLabel(group: string): string {
  return GROUP_SHORT[group] ?? group.slice(0, 3)
}

export const ADMIN_NAV: AdminNavLink[] = [
  { href: '/admin/home', label: 'Home', scope: 'home:read' },
  { href: '/admin/setup', label: 'Setup guide', scope: 'setup_guide:read', bottom: true },
  { href: '/admin/dashboard', label: 'Dashboard', scope: 'dashboard:read', group: 'Overview' },
  { href: '/admin/analytics', label: 'Analytics', scope: 'dashboard:read', group: 'Overview' },
  { href: '/admin/drafts', label: 'My drafts', scope: 'dashboard:read', group: 'Overview' },
  { href: '/admin/traffic', label: 'Traffic', scope: 'traffic:read', group: 'Overview' },
  { href: '/admin/orders', label: 'Orders', scope: 'orders:read', group: 'Orders & fulfilment' },
  { href: '/admin/orders/packing', label: 'Packing station', scope: 'packing:read', group: 'Orders & fulfilment' },
  // Scanners without Orders only: everyone else uses the scan button in the Orders header.
  { href: '/admin/scan', label: 'QuickScan', scope: 'quick_scan:read', group: 'Orders & fulfilment', unlessScope: 'orders:read' },
  { href: '/admin/subscriptions', label: 'Subscriptions', scope: 'subscriptions:read', group: 'Orders & fulfilment' },
  { href: '/admin/returns', label: 'Returns', scope: 'returns:read', group: 'Orders & fulfilment' },
  { href: '/admin/replacements', label: 'Replacements', scope: 'replacements:read', group: 'Orders & fulfilment' },
  { href: '/admin/delhivery', label: 'Pickup requests', scope: 'delhivery:read', group: 'Orders & fulfilment', indiaOnly: true },
  { href: '/admin/packing-slips', label: 'Packing slips', scope: 'packing_slips:read', group: 'Orders & fulfilment' },
  { href: '/admin/labels', label: 'Labels', scope: 'labels:read', group: 'Orders & fulfilment' },
  { href: '/admin/products', label: 'Products', scope: 'products:read', group: 'Catalog' },
  { href: '/admin/categories', label: 'Categories', scope: 'categories:read', group: 'Catalog' },
  { href: '/admin/brands', label: 'Brands', scope: 'brands:read', group: 'Catalog' },
  { href: '/admin/catalog-enrichment', label: 'AI enrichment', scope: 'catalog_enrichment:read', group: 'Catalog' },
  { href: '/admin/data-source', label: 'Data source', scope: 'products:read', group: 'Catalog' },
  { href: '/admin/drive', label: 'Drive', scope: 'drive:read', group: 'Catalog' },
  { href: '/admin/inventory', label: 'Inventory', scope: 'inventory:read', group: 'Inventory' },
  { href: '/admin/suppliers', label: 'Suppliers', scope: 'inventory:read', group: 'Inventory' },
  { href: '/admin/purchase-orders', label: 'Purchase orders', scope: 'inventory:read', group: 'Inventory' },
  { href: '/admin/shelving', label: 'Shelving', scope: 'shelving:read', group: 'Inventory' },
  { href: '/admin/warehouses', label: 'Warehouses', scope: 'warehouses:read', group: 'Inventory' },
  { href: '/admin/customers', label: 'Customers', scope: 'customers:read', group: 'Customers' },
  { href: '/admin/crm', label: 'CRM', scope: 'crm:read', group: 'Customers' },
  { href: '/admin/tasks', label: 'Tasks', scope: 'tasks:read', group: 'Customers' },
  { href: '/admin/reviews', label: 'Reviews', scope: 'reviews:read', group: 'Customers' },
  { href: '/admin/business/customers', label: 'Business customers', scope: 'business_customers:read', group: 'Customers' },
  { href: '/admin/business/rfqs', label: 'Business RFQs', scope: 'business_rfqs:read', group: 'Customers' },
  { href: '/admin/enquiries', label: 'Enquiries', scope: 'enquiries:read', group: 'Customers', indiaOnly: true },
  { href: '/admin/support', label: 'Support', scope: 'customers:read', group: 'Conversations' },
  { href: '/admin/whatsapp', label: 'WhatsApp', scope: 'whatsapp:read', group: 'Conversations', badge: 'whatsapp', indiaOnly: true },
  { href: '/admin/campaigns', label: 'Campaigns', scope: 'campaigns:read', group: 'Marketing' },
  { href: '/admin/customer-programs', label: 'Programs', scope: 'campaigns:read', group: 'Marketing' },
  { href: '/admin/marketing/messaging', label: 'Messaging', scope: 'mailer:read', group: 'Marketing' },
  { href: '/admin/marketing/messaging-templates', label: 'Templates', scope: 'templates:read', group: 'Marketing' },
  { href: '/admin/coupons', label: 'Coupons', scope: 'coupons:read', group: 'Marketing' },
  { href: '/admin/offers', label: 'Offers', scope: 'coupons:read', group: 'Marketing' },
  { href: '/admin/review-forms', label: 'Review forms', scope: 'review_forms:read', group: 'Marketing' },
  { href: '/admin/social-posts', label: 'Social posts', scope: 'social:read', group: 'Marketing' },
  { href: '/admin/google-ads', label: 'Google Ads', scope: 'google_ads:read', group: 'Advertising' },
  { href: '/admin/merchant', label: 'Google Merchant', scope: 'merchant_sync:read', group: 'Advertising' },
  { href: '/admin/meta-ads', label: 'Meta Ads', scope: 'meta_ads:read', group: 'Advertising' },
  { href: '/admin/amazon-ads', label: 'Amazon Ads', scope: 'amazon_ads:read', group: 'Advertising' },
  { href: '/admin/flipkart-ads', label: 'Flipkart Ads', scope: 'flipkart_ads:read', group: 'Advertising' },
  { href: '/admin/myntra-ads', label: 'Myntra Ads', scope: 'myntra_ads:read', group: 'Advertising' },
  { href: '/admin/ajio-ads', label: 'AJIO Ads', scope: 'ajio_ads:read', group: 'Advertising' },
  { href: '/admin/amazon', label: 'Amazon', scope: 'amazon:read', group: 'Sales channels' },
  { href: '/admin/flipkart', label: 'Flipkart', scope: 'flipkart:read', group: 'Sales channels' },
  { href: '/admin/myntra', label: 'Myntra', scope: 'myntra:read', group: 'Sales channels' },
  { href: '/admin/ajio', label: 'AJIO', scope: 'ajio:read', group: 'Sales channels' },
  // Every channel offered in the store's country; a newer one joins this group once connected or opened there.
  { href: '/admin/channels', label: 'Add a sales channel', scope: 'orders:read', group: 'Sales channels', exactMatch: true },
  { href: '/admin/financial', label: 'Financial', scope: 'financial:read', group: 'Finance' },
  { href: '/admin/financial/upi', label: 'Payment confirmations', scope: 'financial:read', group: 'Finance' },
  { href: '/admin/invoices', label: 'Invoices', scope: 'invoices:read', group: 'Finance' },
  { href: '/admin/quotations', label: 'Quotations', scope: 'quotations:read', group: 'Finance' },
  { href: '/admin/cash-sale', label: 'Cash sale', scope: 'invoices:read', group: 'Finance' },
  { href: '/admin/gst', label: 'GST compliance', scope: 'gst:read', group: 'Finance' },
  { href: '/admin/agent', label: 'AI agent', scope: 'agent:read', group: 'AI assistant', exactMatch: true },
  { href: '/admin/agent/logs', label: 'Agent logs', scope: 'agent:read', group: 'AI assistant' },
  // The Block builder (settings/homepage) is a tab of Site builder.
  { href: '/admin/settings/site-builder', label: 'Site builder', scope: 'settings:write', group: 'Online store', matchPaths: ['/admin/settings/homepage'] },
  { href: '/admin/settings/site-controls', label: 'Site controls', scope: 'settings:write', group: 'Online store' },
  { href: '/admin/settings/shipping', label: 'Shipping zones', scope: 'settings:write', group: 'Online store', abroadOnly: true },
  { href: '/admin/settings/taxes', label: 'Taxes', scope: 'settings:write', group: 'Online store', abroadOnly: true },
  { href: '/admin/controls', label: 'Controls', scope: 'controls:read', group: 'Team & settings', ownerOnly: true },
  { href: '/admin/team-hub', label: 'Team hub', scope: 'team_hub:read', group: 'Team & settings' },
  // The Settings hub: Account, Team, Service accounts and Audit log tabs (lib/admin/settings-hub).
  { href: '/admin/settings', label: 'Settings', scope: 'settings:read', group: 'Team & settings', exactMatch: true },
]

/** The channels without pages of their own that the store connected or opened (lib/marketplace/channel-offers), before "Add a sales channel";
 *  that entry goes where the store's country is offered no channel. */
export function withSalesChannels(links: AdminNavLink[], channels: readonly SalesChannelSpec[], offered = true): AdminNavLink[] {
  if (!offered) return links.filter(l => l.href !== '/admin/channels')
  const extra = channels.map(c => ({ href: `/admin${channelPagePath(c)}`, label: c.name, scope: channelScopes(c.id).read, group: 'Sales channels' }))
  const at = links.findIndex(l => l.href === '/admin/channels')
  return at < 0 ? [...links, ...extra] : [...links.slice(0, at), ...extra, ...links.slice(at)]
}

/** Whether stores of this country have the page at all. No region reads India. */
export const navLinkInCountry = (link: AdminNavLink, region?: Pick<StoreRegion, 'isIndia'>): boolean =>
  region?.isIndia === false ? !link.indiaOnly : !link.abroadOnly

/** The sidebar's gate: plan + role scopes (a scope above the role is refused by hasScope). No region reads India. */
export function navLinkVisible(link: AdminNavLink, role: string, scopes: string[], region?: Pick<StoreRegion, 'isIndia'>): boolean {
  if (!navLinkInCountry(link, region)) return false
  if (link.ownerOnly && !isStoreOwner(role)) return false
  // Shown when any hub tab is reachable; points at the first one.
  if (link.href === '/admin/settings') return visibleSettingsHubTabs(role, scopes).length > 0
  if (link.unlessScope && hasScope(role, scopes, link.unlessScope)) return false
  return hasScope(role, scopes, link.scope)
}

/** A link the role could see but the store's plan doesn't include: the sidebar shows it locked. */
export function navLinkLocked(
  link: AdminNavLink,
  role: string,
  scopes: string[],
  lockedScopes: string[] | undefined,
  region?: Pick<StoreRegion, 'isIndia'>
): boolean {
  if (link.href === '/admin/settings') return false
  // Not offered in the store's country: never advertised as an upgrade.
  if (!navLinkInCountry(link, region)) return false
  // Above the role: never advertised as an upgrade.
  if (!roleMayHold(role, link.scope) || (link.ownerOnly && !isStoreOwner(role))) return false
  // A conditional link is only a way in for people who can already use it; never advertised as locked.
  if (link.unlessScope) return false
  if (navLinkVisible(link, role, scopes, region)) return false
  return isPlanLocked(lockedScopes, link.scope)
}
