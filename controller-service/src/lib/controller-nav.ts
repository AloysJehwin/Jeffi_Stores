// The controller sidebar. Single links sit ungrouped; the rest are grouped as AdminSidebarNav expects.
export interface ControllerNavLink {
  href: string
  label: string
  group?: string
  exactMatch?: boolean
  /** Hidden until the managed Google Ads manager keys are set. */
  requiresManagedAds?: boolean
  /** Pinned at the bottom of the sidebar. */
  bottom?: boolean
}

export const CONTROLLER_NAV: ControllerNavLink[] = [
  { href: '/', label: 'Overview', exactMatch: true },
  { href: '/tenants', label: 'Stores', group: 'Tenants' },
  { href: '/store-status', label: 'Store status', group: 'Tenants' },
  { href: '/google-ads', label: 'Google Ads accounts', group: 'Tenants', requiresManagedAds: true },
  { href: '/approvals', label: 'Approvals' },
  { href: '/billing', label: 'Billing' },
  { href: '/pricing', label: 'Pricing', group: 'Pricing' },
  { href: '/domains', label: 'Domains', group: 'Pricing' },
  { href: '/numbers', label: 'Numbers' },
  { href: '/templates', label: 'Templates' },
  { href: '/providers', label: 'Providers', exactMatch: true },
  { href: '/providers/central', label: 'Central providers' },
  { href: '/platform-apps', label: 'Platform apps' },
  { href: '/workflows', label: 'Workflows' },
  { href: '/support', label: 'Support' },
  { href: '/team', label: 'Team & access' },
  { href: '/instances', label: 'Instances', group: 'Infrastructure' },
  { href: '/infrastructure', label: 'Clouds & nodes', group: 'Infrastructure' },
  { href: '/audit', label: 'Audit' },
]

/** Settings: every member's own, pinned under the sidebar. Not in CONTROLLER_NAV (it isn't gated by a scope). */
export const SETTINGS_LINK: ControllerNavLink = { href: '/settings', label: 'Settings', bottom: true }

export function managedAdsReady(): boolean {
  const e = process.env
  return !!(e.GOOGLE_ADS_DEVELOPER_TOKEN && e.GOOGLE_ADS_LOGIN_CUSTOMER_ID && e.GOOGLE_ADS_MANAGER_REFRESH_TOKEN)
}
