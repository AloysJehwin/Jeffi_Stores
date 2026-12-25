import type { AdminPageTab, AdminSearchEntry } from '@/lib/admin/search/types'
import { hasControllerScope, type ControllerScope, type ScopeHolder } from '@/lib/controller-auth/roles'
import { controllerPageRefusal } from '@/lib/auth/controller-access'
import { CONTROLLER_NAV, managedAdsReady, type ControllerNavLink } from '@controller/lib/controller-nav'
import { CONTROLLER_PAGE_TABS, SETTINGS_TABS } from './page-tabs'

// The controller global search index: pages from the sidebar (nav.ts), their tabs, Settings and the quick actions,
// all filtered to the member's effective scopes. A new sidebar page is searchable with no change here.

interface QuickAction {
  id: string
  label: string
  href: string
  /** Absent = any member. */
  scope?: ControllerScope
  keywords?: string[]
}

export const QUICK_ACTIONS: QuickAction[] = [
  { id: 'invite-member', label: 'Invite a team member', href: '/team?invite=1', scope: 'team:write', keywords: ['add', 'people', 'access'] },
  { id: 'approvals', label: 'Open approvals', href: '/approvals', scope: 'tenants:read', keywords: ['kyc', 'review', 'pending'] },
  { id: 'edit-pricing', label: 'Edit pricing', href: '/pricing', scope: 'pricing:write', keywords: ['plans', 'margin', 'rates'] },
  { id: 'request-access', label: 'Request cloud access', href: '/team?tab=grants', scope: 'team:write', keywords: ['aws', 'azure', 'grant'] },
  { id: 'support-inbox', label: 'Open the support inbox', href: '/support', scope: 'support:read', keywords: ['conversations', 'owners', 'leads', 'team whatsapp', 'help'] },
  { id: 'new-canned', label: 'New canned reply', href: '/support?tab=canned', scope: 'support:write', keywords: ['template', 'saved reply'] },
  { id: 'provisioning', label: 'Check provisioning jobs', href: '/infrastructure?tab=provisioning', scope: 'infrastructure:read', keywords: ['builds', 'queue', 'failed'] },
  { id: 'add-passkey', label: 'Add a passkey', href: '/settings?tab=security', keywords: ['security', 'sign-in'] },
  { id: 'sign-out-others', label: 'Sign out other sessions', href: '/settings?tab=sessions', keywords: ['devices', 'logout'] },
]

const pathOf = (href: string) => href.split('?')[0]

function tabHref(page: string, tab: AdminPageTab): string {
  if (tab.href !== undefined) return tab.href === '' ? page : tab.href
  return `${page}?tab=${encodeURIComponent(tab.id)}`
}

export function buildControllerSearchIndex(who: ScopeHolder): AdminSearchEntry[] {
  const entries: AdminSearchEntry[] = []
  const open = (href: string) => !controllerPageRefusal(who, pathOf(href))

  const links: ControllerNavLink[] = CONTROLLER_NAV.filter(l => (!l.requiresManagedAds || managedAdsReady()) && open(l.href))
  for (const l of links) {
    entries.push({ id: `page:${l.href}`, kind: 'page', label: l.label, href: l.href, group: l.group })
    for (const t of CONTROLLER_PAGE_TABS[l.href] ?? []) {
      // The default tab is the page itself.
      if (t.href === '') continue
      entries.push({ id: `tab:${l.href}:${t.id}`, kind: 'tab', label: t.label, href: tabHref(l.href, t), parent: l.label, group: l.group, keywords: t.keywords })
    }
  }

  entries.push({ id: 'page:/settings', kind: 'page', label: 'Settings', href: '/settings', group: 'Account', keywords: ['profile', 'account', 'preferences', 'my profile'] })
  for (const t of SETTINGS_TABS) {
    entries.push({ id: `tab:/settings:${t.id}`, kind: 'tab', label: t.label, href: `/settings?tab=${t.id}`, parent: 'Settings', group: 'Account', keywords: t.keywords })
  }

  for (const a of QUICK_ACTIONS) {
    if (a.scope && !hasControllerScope(who, a.scope)) continue
    if (!open(a.href)) continue
    entries.push({ id: `action:${a.id}`, kind: 'action', label: a.label, href: a.href, keywords: a.keywords })
  }
  return entries
}

/** Every href the index can produce, for the route-coverage test. */
export function searchableHrefs(): string[] {
  return [
    ...CONTROLLER_NAV.map(l => l.href),
    '/settings',
    ...Object.entries(CONTROLLER_PAGE_TABS).map(([page]) => page),
    ...QUICK_ACTIONS.map(a => pathOf(a.href)),
  ]
}
