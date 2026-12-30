import { getScopeForPath, hasScope } from '@/lib/auth/scopes'
import { BUILTIN_SHORTCUT_SCOPES } from '@/lib/auth/shortcut-scopes'
import type { KeyboardShortcuts } from '@/lib/catalog/site-controls'
import { ADMIN_NAV, navLinkLocked, navLinkVisible, type AdminNavLink } from '@/lib/admin/nav'
import { isEuropeanStore } from '@/lib/legals/europe'
import type { StoreRegion } from '@/lib/region/store-region'
import { SETTINGS_HUB_TABS, settingsHubHref, settingsHubRedirect, visibleSettingsHubTabs, type SettingsHubTabId } from '@/lib/admin/settings-hub'
import { PAGE_TABS } from './page-tabs'
import type { AdminPageTab, AdminSearchEntry } from './types'

// The admin global search index. Pages come from the sidebar (lib/admin/nav.ts), tabs from PAGE_TABS and the
// Settings hub, plus the extras below. A new sidebar page is searchable with no change here.

interface ExtraPage {
  href: string
  label: string
  scope: string
  group?: string
  indiaOnly?: true
}

/** Searchable pages that aren't in the sidebar. */
export const EXTRA_PAGES: ExtraPage[] = [
  { href: '/admin/inflation', label: 'Inflation pricing', scope: 'inflation:read', group: 'Team & settings' },
  // In the sidebar only for scanners without Orders; for the rest the orders list links here on phones.
  { href: '/admin/scan', label: 'QuickScan', scope: 'quick_scan:read', group: 'Orders & fulfilment' },
  { href: '/admin/agent/proposed-tools', label: 'Proposed tools', scope: 'agent:read', group: 'AI assistant' },
  { href: '/admin/settings/homepage', label: 'Homepage', scope: 'settings:write', group: 'Online store' },
  { href: '/admin/products/glossary', label: 'Glossary', scope: 'products:read', group: 'Catalog' },
  { href: '/admin/enquiries/sources', label: 'Enquiry sites', scope: 'enquiries:read', group: 'Customers', indiaOnly: true },
]

interface QuickAction {
  id: string
  label: string
  href: string
  scope: string
  keywords?: string[]
}

export const QUICK_ACTIONS: QuickAction[] = [
  { id: 'new-product', label: 'New product', href: '/admin/products/add', scope: 'products:write', keywords: ['add product', 'create'] },
  { id: 'new-category', label: 'New category', href: '/admin/categories/add', scope: 'categories:write' },
  { id: 'new-brand', label: 'New brand', href: '/admin/brands/add', scope: 'brands:write' },
  { id: 'new-invoice', label: 'New offline invoice', href: '/admin/invoices?view=create', scope: 'invoices:write', keywords: ['bill'] },
  { id: 'cash-sale', label: 'New cash sale', href: '/admin/cash-sale', scope: 'invoices:write', keywords: ['pos', 'counter'] },
  { id: 'new-quotation', label: 'New quotation', href: '/admin/quotations?view=editor', scope: 'quotations:write', keywords: ['quote', 'estimate'] },
  { id: 'new-po', label: 'New purchase order', href: '/admin/purchase-orders/new', scope: 'inventory:write', keywords: ['po'] },
  { id: 'new-supplier', label: 'New supplier', href: '/admin/suppliers/new', scope: 'inventory:write', keywords: ['vendor'] },
  { id: 'new-task', label: 'New task', href: '/admin/tasks?create=1', scope: 'tasks:write', keywords: ['issue', 'bug', 'todo', 'follow up'] },
  { id: 'new-coupon', label: 'New coupon', href: '/admin/coupons/add', scope: 'coupons:write', keywords: ['discount', 'promo'] },
  { id: 'new-campaign', label: 'New campaign', href: '/admin/campaigns/new', scope: 'campaigns:write', keywords: ['automation'] },
  { id: 'new-scenario', label: 'New campaign scenario', href: '/admin/campaigns/scenarios/new', scope: 'campaigns:write' },
  { id: 'new-message', label: 'New message', href: '/admin/marketing/messaging/new', scope: 'mailer:write', keywords: ['email', 'sms', 'whatsapp', 'broadcast'] },
  { id: 'new-review-form', label: 'New review form', href: '/admin/review-forms/add', scope: 'review_forms:write' },
  { id: 'new-service-account', label: 'New service account', href: '/admin/service-accounts/add', scope: 'service_accounts:write', keywords: ['api key', 'token'] },
]

/** Synonyms for sidebar pages, so "stock" finds Inventory. */
export const PAGE_KEYWORDS: Record<string, string[]> = {
  '/admin/setup': ['onboarding', 'getting started'],
  '/admin/home': ['home', 'start', 'today', 'assistant'],
  '/admin/dashboard': ['overview', 'analytics'],
  '/admin/analytics': ['custom dashboards', 'reports', 'charts', 'kpi', 'metrics'],
  '/admin/drafts': ['draft requests', 'handover', 'approve', 'who is editing', 'locks'],
  '/admin/products': ['catalogue', 'catalog', 'items', 'sku'],
  '/admin/catalog-enrichment': ['ai', 'descriptions'],
  '/admin/data-source': ['import', 'feed', 'csv'],
  '/admin/drive': ['files', 'documents', 'gallery'],
  '/admin/orders': ['sales'],
  '/admin/subscriptions': ['recurring'],
  '/admin/quotations': ['quotes', 'estimate'],
  '/admin/invoices': ['bills', 'billing'],
  '/admin/cash-sale': ['pos', 'counter'],
  '/admin/customers': ['users', 'buyers'],
  '/admin/support': ['tickets', 'help'],
  '/admin/whatsapp': ['chat', 'messages', 'whatsapp business', 'inbox'],
  '/admin/tasks': ['todo', 'issues', 'jira', 'kanban', 'sprint', 'follow-ups'],
  '/admin/team-hub': ['chat', 'messages', 'dm', 'meet', 'calendar', 'colleagues'],
  '/admin/returns': ['refund', 'rma'],
  '/admin/controls': ['inflation', 'price rules'],
  '/admin/delhivery': ['shipping', 'courier', 'pickup'],
  '/admin/packing-slips': ['pack', 'dispatch'],
  '/admin/labels': ['barcode', 'print', 'sticker'],
  '/admin/scan': ['barcode', 'scanner'],
  '/admin/financial': ['accounts', 'finance', 'money'],
  '/admin/financial/upi': ['payments', 'upi', 'utr', 'bank transfer'],
  '/admin/inventory': ['stock', 'warehouse'],
  '/admin/suppliers': ['vendors'],
  '/admin/purchase-orders': ['po', 'procurement'],
  '/admin/shelving': ['bins', 'racks', 'location'],
  '/admin/gst': ['tax', 'gstr'],
  '/admin/settings/taxes': ['vat', 'gst', 'sales tax', 'mwst', 'tva', 'iva'],
  '/admin/traffic': ['analytics', 'visitors'],
  '/admin/coupons': ['discount', 'promo code'],
  '/admin/offers': ['discount', 'deal', 'sale'],
  '/admin/marketing/messaging': ['email', 'sms', 'whatsapp', 'mailer', 'broadcast'],
  '/admin/marketing/messaging-templates': ['email', 'sms', 'whatsapp'],
  '/admin/campaigns': ['automation', 'abandoned cart'],
  '/admin/customer-programs': ['loyalty', 'referrals', 'points'],
  '/admin/reviews': ['ratings', 'feedback'],
  '/admin/agent': ['ai', 'assistant', 'chat'],
  '/admin/settings/site-builder': ['theme', 'design', 'storefront'],
  '/admin/settings/site-controls': ['shortcuts', 'toggles', 'features'],
  '/admin/wallet': ['balance', 'recharge', 'top up'],
}

/** Extra search words for a Settings hub tab. */
const HUB_TAB_KEYWORDS: Partial<Record<SettingsHubTabId, string[]>> = {
  security: ['passkey', 'two-factor', '2FA', 'recovery codes', 'sign-in'],
  assistant: ['ai', 'keyboard', 'hotkeys', 'shortcuts', 'floating button'],
  'daily-email': ['digest', 'report', 'ops'],
}

/** Admin routes that are deliberately not searchable (redirect aliases, sign-in flows, create forms behind QUICK_ACTIONS). */
export const NOT_SEARCHABLE: string[] = [
  '/admin',
  '/admin/login',
  '/admin/cli/authorize',
  '/admin/loyalty',
  '/admin/referrals',
  '/admin/mailer',
  '/admin/mailer/new',
  '/admin/merchant-sync',
  '/admin/campaigns/scenarios',
  '/admin/inventory/po/new',
  // The locked screen a plan-locked page is rewritten to; never a destination of its own.
  '/admin/plan-locked',
  // The installed app's offline fallback; the service worker serves it, nobody navigates to it.
  '/admin/offline',
  // The hand-over page of links from mails and WhatsApp (lib/admin/open-link).
  '/admin/open',
]

export interface SearchIndexOptions {
  role: string
  scopes: string[]
  /** Scopes the role grants but the plan doesn't sell (session.lockedScopes); those pages are listed locked. */
  lockedScopes?: string[]
  /** The store's region: India-only pages and tabs are left out elsewhere (lib/admin/nav), Europe-only tabs outside
   *  Europe. None reads India. */
  region?: Pick<StoreRegion, 'isIndia'> & Partial<Pick<StoreRegion, 'country'>>
  /** The shipping wallet is shown only to tenants on platform Delhivery (see AdminLayout). */
  showWallet?: boolean
  shortcuts?: KeyboardShortcuts
}

interface PageMeta {
  href: string
  label: string
  group?: string
}

function pathOf(href: string): string {
  return href.split('?')[0]
}

/** The route's own gate (what the middleware checks), on top of the entry's declared scope. */
function routeOpen(href: string, role: string, scopes: string[]): boolean {
  const routeScope = getScopeForPath(pathOf(href))
  return !routeScope || hasScope(role, scopes, routeScope)
}

function tabOpen(tab: AdminPageTab, href: string, role: string, scopes: string[]): boolean {
  if (tab.scope && !hasScope(role, scopes, tab.scope)) return false
  if (tab.anyScope && !tab.anyScope.some(sc => hasScope(role, scopes, sc))) return false
  return routeOpen(href, role, scopes)
}

function customShortcuts(shortcuts?: KeyboardShortcuts): { path: string; combo: string }[] {
  try {
    const list = JSON.parse(shortcuts?.customShortcuts || '[]')
    return Array.isArray(list) ? list.filter(c => c?.path && c?.combo) : []
  } catch {
    return []
  }
}

export function buildAdminSearchIndex({ role, scopes, lockedScopes, region, showWallet, shortcuts }: SearchIndexOptions): AdminSearchEntry[] {
  const entries: AdminSearchEntry[] = []
  const pages = new Map<string, PageMeta>()

  const addPage = (link: Pick<AdminNavLink, 'href' | 'label' | 'group' | 'locked'>) => {
    if (pages.has(link.href)) return
    pages.set(link.href, link)
    entries.push({
      id: `page:${link.href}`,
      kind: 'page',
      label: link.label,
      href: link.href,
      group: link.group,
      keywords: PAGE_KEYWORDS[link.href],
      ...(link.locked ? { locked: true } : {}),
    })
  }

  const hubTabs = visibleSettingsHubTabs(role, scopes)
  for (const link of ADMIN_NAV) {
    if (!navLinkVisible(link, role, scopes, region)) {
      // Not in the plan: searchable, opens the upgrade screen (so no routeOpen check).
      if (navLinkLocked(link, role, scopes, lockedScopes, region)) addPage({ ...link, locked: true })
      continue
    }
    if (link.href === '/admin/settings') {
      addPage({ href: settingsHubHref(hubTabs[0].id, role, scopes), label: link.label, group: link.group })
      continue
    }
    if (!routeOpen(link.href, role, scopes)) continue
    addPage(link)
  }
  if (showWallet) addPage({ href: '/admin/wallet', label: 'Wallet', group: 'Finance' })
  for (const p of EXTRA_PAGES) {
    if (p.indiaOnly && region?.isIndia === false) continue
    if (hasScope(role, scopes, p.scope) && routeOpen(p.href, role, scopes)) addPage(p)
  }

  // Standalone routes of hub tabs (/admin/team, /admin/audit …) redirect into the hub; link there directly.
  const inHub = hasScope(role, scopes, 'settings:read')
  const hubIdByPath = new Map<string, SettingsHubTabId>()
  for (const t of hubTabs) {
    const href = settingsHubHref(t.id, role, scopes)
    entries.push({ id: `tab:/admin/settings:${t.id}`, kind: 'tab', label: t.label, href, parent: 'Settings', group: 'Team & settings', keywords: HUB_TAB_KEYWORDS[t.id] })
    pages.set(t.href, { href, label: t.label, group: 'Team & settings' })
    if (t.href !== '/admin/settings') hubIdByPath.set(t.href, t.id)
  }
  const toHub = (href: string) => {
    const hubId = hubIdByPath.get(pathOf(href))
    if (!inHub || !hubId) return href
    return settingsHubRedirect(hubId, Object.fromEntries(new URLSearchParams(href.split('?')[1] || '')))
  }

  for (const [pageHref, tabs] of Object.entries(PAGE_TABS)) {
    const page = pages.get(pageHref)
    if (!page) continue
    for (const tab of tabs) {
      if (tab.indiaOnly && region?.isIndia === false) continue
      if (tab.europeOnly && !isEuropeanStore(region?.country)) continue
      const raw = tab.href ?? `${pageHref}?tab=${encodeURIComponent(tab.id)}`
      if (!tabOpen(tab, raw, role, scopes)) continue
      const href = toHub(raw)
      entries.push({
        id: `tab:${pageHref}:${tab.id}`,
        kind: 'tab',
        label: tab.label,
        href,
        parent: page.label,
        group: page.group,
        keywords: tab.keywords,
      })
    }
  }

  for (const a of QUICK_ACTIONS) {
    if (!hasScope(role, scopes, a.scope) || !routeOpen(a.href, role, scopes)) continue
    entries.push({ id: `action:${a.id}`, kind: 'action', label: a.label, href: a.href, keywords: a.keywords })
  }

  // Show each entry's keyboard shortcut: custom combos win over built-ins, like AdminShortcutHandler.
  const combos = new Map<string, string>()
  for (const c of customShortcuts(shortcuts)) if (!combos.has(c.path)) combos.set(c.path, c.combo)
  if (shortcuts) {
    for (const [field, { path }] of Object.entries(BUILTIN_SHORTCUT_SCOPES)) {
      const combo = shortcuts[field as keyof typeof BUILTIN_SHORTCUT_SCOPES]
      if (combo && !combos.has(path)) combos.set(path, combo)
    }
  }
  for (const e of entries) {
    const combo = combos.get(e.href)
    if (combo) e.shortcut = combo
  }

  return entries
}

/** Every href the index can produce for some admin, for the route-coverage test. */
export function searchableHrefs(): string[] {
  return [
    ...ADMIN_NAV.map(l => l.href),
    '/admin/wallet',
    ...EXTRA_PAGES.map(p => p.href),
    ...SETTINGS_HUB_TABS.map(t => t.href),
    ...Object.keys(PAGE_TABS),
    ...QUICK_ACTIONS.map(a => a.href),
  ].map(pathOf)
}
