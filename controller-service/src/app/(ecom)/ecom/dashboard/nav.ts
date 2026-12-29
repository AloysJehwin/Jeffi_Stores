import type { LucideIcon } from 'lucide-react'
import { LayoutDashboard, Globe, Truck, Receipt, BookOpen, Landmark, CreditCard, Building2, Wallet, KeyRound, MessageSquare, FileText, Store, LayoutGrid, Server, PanelsTopLeft, BadgeCheck, User, Gift, Handshake, LifeBuoy } from 'lucide-react'
import type { ServiceType } from '@/lib/tenant-registry'

export interface NavItem {
  href: string
  /** Message key under controller.ecom, as are group titles. */
  label: string
  icon: LucideIcon
  exact?: boolean
  requires?: ServiceType      // shown only when the tenant has this service ('store' pages also call requireStore())
  hideWhen?: ServiceType      // shown only when the tenant does NOT have this service
  flag?: string               // shown only when the console is given this flag (the layout passes 'partner' to partners)
  indiaOnly?: boolean         // gone for a store abroad (its page also calls requireIndia())
}
export interface NavGroup {
  title?: string
  items: NavItem[]
}

// One entry per owner-facing surface. New services: add a row here + a page under dashboard/.
// i18n-keys: controller.ecom.console.nav.*
// i18n-keys: controller.ecom.console.navGroups.*
export const NAV_GROUPS: NavGroup[] = [
  { items: [{ href: '/dashboard', label: 'console.nav.overview', icon: LayoutDashboard, exact: true }] },
  {
    title: 'console.navGroups.store',
    items: [
      { href: '/dashboard/domains', label: 'console.nav.domains', icon: Globe, requires: 'store' },
      { href: '/dashboard/delivery', label: 'console.nav.delivery', icon: Truck, requires: 'store', indiaOnly: true },
      { href: '/dashboard/compute', label: 'console.nav.planServers', icon: Server, requires: 'store' },
      { href: '/dashboard/add-store', label: 'console.nav.addStore', icon: Store, hideWhen: 'store' },
    ],
  },
  {
    title: 'console.navGroups.developers',
    items: [
      { href: '/dashboard/services', label: 'console.nav.services', icon: LayoutGrid },
      { href: '/dashboard/api-keys', label: 'console.nav.apiKeys', icon: KeyRound },
      { href: '/dashboard/messaging', label: 'console.nav.messaging', icon: MessageSquare, requires: 'messaging' },
      { href: '/dashboard/documents', label: 'console.nav.documents', icon: FileText, requires: 'documents' },
    ],
  },
  {
    // Sites lists the owner's sites; each site's pages (/dashboard/showcase/[siteId]/…) keep it highlighted.
    title: 'console.navGroups.showcase',
    items: [
      { href: '/dashboard/showcase', label: 'console.nav.sites', icon: PanelsTopLeft, requires: 'showcase' },
      { href: '/dashboard/showcase', label: 'console.nav.getWebsite', icon: PanelsTopLeft, exact: true, hideWhen: 'showcase' },
    ],
  },
  {
    title: 'console.navGroups.finance',
    items: [
      { href: '/dashboard/wallet', label: 'console.nav.wallet', icon: Wallet },
      { href: '/dashboard/transactions', label: 'console.nav.transactions', icon: Receipt, requires: 'store' },
      { href: '/dashboard/ledger', label: 'console.nav.ledger', icon: BookOpen, requires: 'store', indiaOnly: true },
      { href: '/dashboard/payouts', label: 'console.nav.payouts', icon: Landmark, indiaOnly: true },
      { href: '/dashboard/refer', label: 'console.nav.refer', icon: Gift },
      { href: '/dashboard/partner', label: 'console.nav.partner', icon: Handshake, flag: 'partner' },
    ],
  },
  {
    title: 'console.navGroups.account',
    items: [
      { href: '/dashboard/account', label: 'console.nav.signInDetails', icon: User },
      { href: '/dashboard/billing', label: 'console.nav.billing', icon: CreditCard, requires: 'store' },
      { href: '/dashboard/business', label: 'console.nav.verification', icon: Building2 },
      { href: '/dashboard/licences', label: 'console.nav.licences', icon: BadgeCheck, requires: 'store', indiaOnly: true },
      { href: '/dashboard/problems', label: 'console.nav.problems', icon: LifeBuoy },
    ],
  },
]

export function navFor(serviceTypes: string[], flags: string[] = [], india = true): NavGroup[] {
  const has = (s?: ServiceType) => !s || serviceTypes.includes(s)
  return NAV_GROUPS.map(g => ({ ...g, items: g.items.filter(i => has(i.requires) && !(i.hideWhen && serviceTypes.includes(i.hideWhen)) && (!i.flag || flags.includes(i.flag)) && (india || !i.indiaOnly)) })).filter(g => g.items.length)
}
