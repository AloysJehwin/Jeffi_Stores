// The controller sidebar. Single links sit ungrouped; the rest are grouped as AdminSidebarNav expects.
export interface ControllerNavLink {
  href: string
  label: string
  group?: string
  exactMatch?: boolean
  /** Hidden until the managed Google Ads manager keys are set. */
  requiresManagedAds?: boolean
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
  { href: '/providers', label: 'Providers' },
  { href: '/outreach', label: 'Outreach' },
  { href: '/support', label: 'Support' },
  { href: '/team', label: 'Team & access' },
  { href: '/instances', label: 'Instances', group: 'Infrastructure' },
  { href: '/infrastructure', label: 'Clouds & nodes', group: 'Infrastructure' },
  { href: '/audit', label: 'Audit' },
]

export function managedAdsReady(): boolean {
  const e = process.env
  return !!(e.GOOGLE_ADS_DEVELOPER_TOKEN && e.GOOGLE_ADS_LOGIN_CUSTOMER_ID && e.GOOGLE_ADS_MANAGER_REFRESH_TOKEN)
}
