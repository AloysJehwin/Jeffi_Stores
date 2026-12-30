import { getTranslations } from 'next-intl/server'
import type { ScopeHolder } from '@/lib/controller-auth/roles'
import { controllerPageRefusal } from '@/lib/auth/controller-access'
import { anchorText } from '@/lib/admin/search/anchor-text'
import { componentEntries, placeFromIndex, type AnchorPlace, type AnchorRow } from '@/lib/admin/search/anchors'
import type { AdminSearchEntry } from '@/lib/admin/search/types'
import { localizeSearchEntries } from '@controller/lib/nav-text'
import { navFor } from '@controller/app/(ecom)/ecom/dashboard/nav'
import ANCHORS from './anchors.json'
import { buildControllerSearchIndex } from './registry'
import { CONTROLLER_PAGE_TABS } from './page-tabs'

// The component level of the controller's search and of the ecom console's links: generated anchors
// (infra/scripts/component-anchors.mjs) on the pages the visitor can open. Served on demand by the anchors routes.

const ROWS = ANCHORS as { controller: AnchorRow[]; ecom: AnchorRow[] }

// A page's default tab has no index entry: its components open on the bare page.
const DEFAULT_TABS = Object.fromEntries(Object.entries(CONTROLLER_PAGE_TABS).map(([page, tabs]) => [page, tabs.filter(t => t.href === '').map(t => t.id)]))

export async function controllerComponentEntries(who: ScopeHolder): Promise<AdminSearchEntry[]> {
  const [t, { text, english }] = await Promise.all([getTranslations('controller.console'), anchorText('controller')])
  const index = localizeSearchEntries(t, buildControllerSearchIndex(who))
  return componentEntries(ROWS.controller, placeFromIndex(index, DEFAULT_TABS, page => !controllerPageRefusal(who, page)), text, english)
}

// Console tabs a link can open. Documents keeps its tab in the hash, which the link needs, so only its first tab is reachable.
const ECOM_TABS: Record<string, { initial: string; param?: string }> = {
  '/dashboard/messaging': { initial: 'log', param: 'tab' },
  '/dashboard/documents': { initial: 'documents' },
}

/** Where an ecom console row opens: its page when the console's nav shows that page (or the page under it). */
export function ecomPlace(items: { href: string; label: string }[], label: (key: string) => string) {
  return (row: AnchorRow): AnchorPlace | null => {
    const item = items
      .filter(i => row.page === i.href || (i.href !== '/dashboard' && row.page.startsWith(`${i.href}/`)))
      .sort((a, b) => b.href.length - a.href.length)[0]
    if (!item) return null
    let href = row.page
    if (row.tabs?.length) {
      const spec = ECOM_TABS[row.page]
      const tab = spec && (spec.param ? row.tabs[0] : row.tabs.find(id => id === spec.initial))
      if (!spec || !tab) return null
      if (tab !== spec.initial) href = `${row.page}?${spec.param}=${encodeURIComponent(tab)}`
    }
    return { href, crumbs: [label(item.label)] }
  }
}

export async function ecomComponentEntries(serviceTypes: string[], flags: string[], india = true): Promise<AdminSearchEntry[]> {
  const [t, { text, english }] = await Promise.all([getTranslations('controller.ecom'), anchorText('controller')])
  const items = navFor(serviceTypes, flags, india).flatMap(g => g.items)
  return componentEntries(ROWS.ecom, ecomPlace(items, key => t(key)), text, english)
}
