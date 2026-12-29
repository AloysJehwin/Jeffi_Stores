// The controller sidebar, grouped like the admin panel's (AdminSidebarNav draws the groups in first-link order; the
// collapsed captions are in lib/admin/nav.ts GROUP_SHORT). Each page keeps its own access-area gate (controllerPageRefusal).
export interface ControllerNavLink {
  href: string
  label: string
  group?: string
  exactMatch?: boolean
  /** Pages that light this entry up as well. */
  matchPaths?: string[]
  /** A tab of that page: in the menu only for a member who can't open the page itself (menuLinks). */
  tabOf?: string
  /** Hidden until the managed Google Ads manager keys are set. */
  requiresManagedAds?: boolean
  /** Pinned at the bottom of the sidebar. */
  bottom?: boolean
}

export const CONTROLLER_NAV: ControllerNavLink[] = [
  { href: '/', label: 'Home', exactMatch: true },
  { href: '/tenants', label: 'Stores', group: 'Stores' },
  { href: '/approvals', label: 'Approvals', group: 'Stores' },
  { href: '/store-status', label: 'Store status', group: 'Stores' },
  { href: '/support', label: 'Support', group: 'Stores' },
  { href: '/google-ads', label: 'Google Ads accounts', group: 'Stores', requiresManagedAds: true },
  { href: '/overview', label: 'Overview', group: 'Billing & pricing' },
  { href: '/billing', label: 'Billing', group: 'Billing & pricing' },
  { href: '/spend', label: 'Spend', group: 'Billing & pricing' },
  { href: '/pricing', label: 'Pricing', group: 'Billing & pricing' },
  { href: '/domains', label: 'Domains', group: 'Billing & pricing' },
  { href: '/workflows', label: 'Workflows', group: 'Workflows' },
  { href: '/templates', label: 'Templates', group: 'Workflows' },
  { href: '/marketing/traffic', label: 'Traffic', group: 'Marketing' },
  { href: '/marketing/new-stores', label: 'New stores', group: 'Marketing' },
  { href: '/marketing/campaigns', label: 'Campaigns', group: 'Marketing' },
  { href: '/marketing/google-ads', label: 'Google Ads', group: 'Marketing' },
  { href: '/marketing/meta-ads', label: 'Meta Ads', group: 'Marketing' },
  { href: '/marketing/social', label: 'Social posts', group: 'Marketing' },
  { href: '/marketing/partners', label: 'Partners', group: 'Marketing' },
  { href: '/marketing/coupons', label: 'Coupons', group: 'Marketing' },
  { href: '/providers', label: 'Providers', group: 'Providers', exactMatch: true, matchPaths: ['/providers/numbers'] },
  { href: '/providers/central', label: 'Central providers', group: 'Providers' },
  { href: '/providers/registry', label: 'Provider registry', group: 'Providers' },
  { href: '/providers/numbers', label: 'Numbers', group: 'Providers', tabOf: '/providers' },
  { href: '/platform-apps', label: 'Platform apps', group: 'Providers' },
  { href: '/instances', label: 'Instances', group: 'Infrastructure' },
  { href: '/infrastructure', label: 'Clouds & nodes', group: 'Infrastructure' },
  { href: '/team-hub', label: 'Team hub', group: 'Team & access' },
  { href: '/team', label: 'Team & access', group: 'Team & access' },
  { href: '/team/dev-credentials', label: 'Dev credentials', group: 'Team & access', tabOf: '/team' },
  { href: '/audit', label: 'Audit', group: 'Team & access' },
]

/** The sidebar's entries out of the pages a member can open: a tab of one of them has none of its own. */
export function menuLinks(links: ControllerNavLink[]): ControllerNavLink[] {
  return links.filter(l => !l.tabOf || !links.some(o => o.href === l.tabOf))
}

/** Settings: every member's own, pinned under the sidebar. Not in CONTROLLER_NAV (it isn't gated by a scope). */
export const SETTINGS_LINK: ControllerNavLink = { href: '/settings', label: 'Settings', bottom: true }

export function managedAdsReady(): boolean {
  const e = process.env
  return !!(e.GOOGLE_ADS_DEVELOPER_TOKEN && e.GOOGLE_ADS_LOGIN_CUSTOMER_ID && e.GOOGLE_ADS_MANAGER_REFRESH_TOKEN)
}
