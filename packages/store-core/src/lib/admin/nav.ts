import { hasScope, isPlatformAdmin, isPlatformOwner } from '@/lib/auth/scopes'
import { visibleSettingsHubTabs } from '@/lib/admin/settings-hub'

// The admin sidebar, and the pages the global search starts from (lib/admin/search/registry.ts).
export interface AdminNavLink {
  href: string
  label: string
  scope: string
  group?: string
  bottom?: boolean
  exactMatch?: boolean
  mobileOnly?: boolean
  platformAdminOnly?: boolean
  ownerOnly?: boolean
  /** Only for "managed by Jeffi" Ads; hidden until the manager account keys are set. */
  requiresManagedAds?: boolean
  matchPaths?: string[]
}

export const ADMIN_NAV: AdminNavLink[] = [
  { href: '/admin/setup', label: 'Setup guide', scope: 'setup_guide:read', bottom: true },
  { href: '/admin/dashboard', label: 'Dashboard', scope: 'dashboard:read' },
  { href: '/admin/products', label: 'Products', scope: 'products:read', group: 'Catalogue' },
  { href: '/admin/categories', label: 'Categories', scope: 'categories:read', group: 'Catalogue' },
  { href: '/admin/brands', label: 'Brands', scope: 'brands:read', group: 'Catalogue' },
  { href: '/admin/catalog-enrichment', label: 'AI Enrichment', scope: 'catalog_enrichment:read', group: 'Catalogue' },
  { href: '/admin/merchant', label: 'Google Merchant', scope: 'merchant_sync:read', group: 'Catalogue' },
  { href: '/admin/amazon', label: 'Amazon', scope: 'amazon:read', group: 'Catalogue' },
  { href: '/admin/myntra', label: 'Myntra', scope: 'myntra:read', group: 'Catalogue' },
  { href: '/admin/ajio', label: 'AJIO', scope: 'ajio:read', group: 'Catalogue' },
  { href: '/admin/flipkart', label: 'Flipkart', scope: 'flipkart:read', group: 'Catalogue' },
  { href: '/admin/data-source', label: 'Data Source', scope: 'products:read', group: 'Catalogue' },
  { href: '/admin/social-posts', label: 'Social Posts', scope: 'social:read', group: 'Catalogue' },
  { href: '/admin/drive', label: 'Drive', scope: 'drive:read', group: 'Catalogue' },
  { href: '/admin/orders', label: 'Orders', scope: 'orders:read', group: 'Sales' },
  { href: '/admin/subscriptions', label: 'Subscriptions', scope: 'subscriptions:read', group: 'Sales' },
  { href: '/admin/quotations', label: 'Quotations', scope: 'quotations:read', group: 'Sales' },
  { href: '/admin/invoices', label: 'Invoices', scope: 'invoices:read', group: 'Sales' },
  { href: '/admin/cash-sale', label: 'Cash Sale', scope: 'invoices:read', group: 'Sales' },
  { href: '/admin/customers', label: 'Customers', scope: 'customers:read', group: 'Sales' },
  { href: '/admin/support', label: 'Support', scope: 'customers:read', group: 'Sales' },
  { href: '/admin/crm', label: 'CRM', scope: 'crm:read', group: 'Sales' },
  { href: '/admin/tasks', label: 'Tasks', scope: 'tasks:read', group: 'Sales' },
  { href: '/admin/returns', label: 'Returns', scope: 'returns:read', group: 'Actions' },
  { href: '/admin/replacements', label: 'Replacements', scope: 'replacements:read', group: 'Actions' },
  { href: '/admin/controls', label: 'Controls', scope: 'controls:read', group: 'Actions' },
  { href: '/admin/delhivery', label: 'Pickup Request', scope: 'delhivery:read', group: 'Fulfilment' },
  { href: '/admin/packing-slips', label: 'Packing Slips', scope: 'packing_slips:read', group: 'Fulfilment' },
  { href: '/admin/labels', label: 'Labels', scope: 'labels:read', group: 'Fulfilment' },
  { href: '/admin/scan', label: 'QuickScan', scope: 'quick_scan:read', group: 'Fulfilment', mobileOnly: true },
  { href: '/admin/financial', label: 'Financial', scope: 'financial:read', group: 'Finance' },
  { href: '/admin/financial/upi', label: 'UPI Confirmations', scope: 'financial:read', group: 'Finance' },
  { href: '/admin/inventory', label: 'Inventory', scope: 'inventory:read', group: 'Finance' },
  { href: '/admin/suppliers', label: 'Suppliers', scope: 'inventory:read', group: 'Finance' },
  { href: '/admin/purchase-orders', label: 'Purchase Orders', scope: 'inventory:read', group: 'Finance' },
  { href: '/admin/shelving', label: 'Shelving', scope: 'shelving:read', group: 'Finance' },
  { href: '/admin/gst', label: 'GST Compliance', scope: 'gst:read', group: 'Finance' },
  { href: '/admin/traffic', label: 'Traffic', scope: 'traffic:read', group: 'Marketing' },
  { href: '/admin/google-ads', label: 'Google Ads', scope: 'google_ads:read', group: 'Marketing' },
  { href: '/admin/amazon-ads', label: 'Amazon Ads', scope: 'amazon_ads:read', group: 'Marketing' },
  { href: '/admin/myntra-ads', label: 'Myntra Ads', scope: 'myntra_ads:read', group: 'Marketing' },
  { href: '/admin/ajio-ads', label: 'AJIO Ads', scope: 'ajio_ads:read', group: 'Marketing' },
  { href: '/admin/flipkart-ads', label: 'Flipkart Ads', scope: 'flipkart_ads:read', group: 'Marketing' },
  { href: '/admin/meta-ads', label: 'Meta Ads', scope: 'meta_ads:read', group: 'Marketing' },
  { href: '/admin/coupons', label: 'Coupons', scope: 'coupons:read', group: 'Marketing' },
  { href: '/admin/offers', label: 'Offers', scope: 'coupons:read', group: 'Marketing' },
  { href: '/admin/review-forms', label: 'Review Forms', scope: 'review_forms:read', group: 'Marketing' },
  { href: '/admin/marketing/messaging', label: 'Messaging', scope: 'mailer:read', group: 'Marketing' },
  { href: '/admin/marketing/messaging-templates', label: 'Templates', scope: 'templates:read', group: 'Marketing' },
  { href: '/admin/campaigns', label: 'Campaigns', scope: 'campaigns:read', group: 'Marketing' },
  { href: '/admin/customer-programs', label: 'Programs', scope: 'campaigns:read', group: 'Marketing' },
  { href: '/admin/reviews', label: 'Reviews', scope: 'reviews:read', group: 'Marketing' },
  { href: '/admin/agent', label: 'AI Agent', scope: 'agent:read', group: 'AI', exactMatch: true },
  { href: '/admin/agent/logs', label: 'Agent Logs', scope: 'agent:read', group: 'AI' },
  {
    href: '/admin/business/customers',
    label: 'Business Customers',
    scope: 'business_customers:read',
    group: 'Business',
  },
  { href: '/admin/business/rfqs', label: 'Business RFQs', scope: 'business_rfqs:read', group: 'Business' },
  // Ecom Store — SaaS control plane. superAdminOnly: only the platform operator sees this group.
  // Placed above Settings per nav ordering.
  {
    href: '/admin/ecom/customers',
    label: 'Customers',
    scope: 'ecom_customers:read',
    group: 'Ecom Store',
    platformAdminOnly: true,
  },
  {
    href: '/admin/ecom/instances',
    label: 'Instances',
    scope: 'ecom_instances:read',
    group: 'Ecom Store',
    platformAdminOnly: true,
  },
  {
    href: '/admin/ecom/store-status',
    label: 'Store Status',
    scope: 'ecom_customers:read',
    group: 'Ecom Store',
    platformAdminOnly: true,
  },
  {
    href: '/admin/ecom/google-ads',
    label: 'Google Ads Accounts',
    scope: 'ecom_instances:read',
    group: 'Ecom Store',
    platformAdminOnly: true,
    // Only for "managed by Jeffi" Ads; hidden until the manager account keys are set.
    requiresManagedAds: true,
  },
  {
    href: '/admin/ecom/billing',
    label: 'Billing',
    scope: 'ecom_billing:read',
    group: 'Ecom Store',
    platformAdminOnly: true,
  },
  {
    href: '/admin/ecom/domains',
    label: 'Domains',
    scope: 'ecom_billing:read',
    group: 'Ecom Store',
    platformAdminOnly: true,
  },
  {
    href: '/admin/ecom/configuration',
    label: 'Configuration',
    scope: 'ecom_billing:read',
    group: 'Ecom Store',
    platformAdminOnly: true,
  },
  {
    href: '/admin/ecom/outreach',
    label: 'Outreach',
    scope: 'ecom_outreach:read',
    group: 'Ecom Store',
    platformAdminOnly: true,
  },
  { href: '/admin/settings/site-builder', label: 'Site Builder', scope: 'settings:write', group: 'Settings' },
  { href: '/admin/settings/site-controls', label: 'Site Controls', scope: 'settings:write', group: 'Settings' },
  {
    href: '/admin/settings/ai-pricing',
    label: 'AI Pricing',
    scope: 'ecom_billing:read',
    group: 'Settings',
    platformAdminOnly: true,
  },
  // The Settings hub: Account, Team, Service accounts and Audit log tabs (lib/admin/settings-hub).
  { href: '/admin/settings', label: 'Settings', scope: 'settings:read', group: 'Settings', exactMatch: true },
]

export function managedAdsReady(): boolean {
  const e = process.env
  return !!(e.GOOGLE_ADS_DEVELOPER_TOKEN && e.GOOGLE_ADS_LOGIN_CUSTOMER_ID && e.GOOGLE_ADS_MANAGER_REFRESH_TOKEN)
}

/** The sidebar's gate: plan + role scopes, platform/owner-only flags, managed Ads keys. */
export function navLinkVisible(link: AdminNavLink, role: string, scopes: string[]): boolean {
  // Shown when any hub tab is reachable; points at the first one.
  if (link.href === '/admin/settings') return visibleSettingsHubTabs(role, scopes).length > 0
  if (link.platformAdminOnly && !isPlatformAdmin(role)) return false
  if (link.ownerOnly && !isPlatformOwner(role)) return false
  if (link.requiresManagedAds && !managedAdsReady()) return false
  return hasScope(role, scopes, link.scope)
}
