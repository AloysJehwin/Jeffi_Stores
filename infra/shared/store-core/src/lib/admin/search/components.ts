import { getTranslations } from 'next-intl/server'
import { ADMIN_NAV, navLinkInCountry } from '@/lib/admin/nav'
import { localizeSearchEntries } from '@/lib/admin/nav-i18n'
import { getScopeForPath, hasScope } from '@/lib/auth/scopes'
import ANCHORS from './anchors.json'
import { anchorText } from './anchor-text'
import { componentEntries, placeFromIndex, rowsForCountry, type AnchorRow } from './anchors'
import { buildAdminSearchIndex, type SearchIndexOptions } from './registry'
import type { AdminSearchEntry } from './types'

// The component level of the admin search: generated anchors (infra/scripts/component-anchors.mjs) on the pages and tabs
// this admin's index already holds, so a component follows its page's scope and plan gates. Served by
// /api/admin/search/anchors on demand: too many entries to send with every layout render.

export const ADMIN_ANCHORS: AnchorRow[] = (ANCHORS as { admin: AnchorRow[] }).admin

export async function adminComponentEntries(opts: SearchIndexOptions): Promise<AdminSearchEntry[]> {
  const [core, { text, english: en }] = await Promise.all([getTranslations('admin.core'), anchorText('admin')])
  const index = localizeSearchEntries(buildAdminSearchIndex(opts), core)
  // Pages outside the index (add forms) follow their route's scope, as the middleware does; a page the store's country
  // doesn't have stays out.
  const open = (page: string) => {
    if (ADMIN_NAV.some(l => l.href === page && !navLinkInCountry(l, opts.region))) return false
    const scope = getScopeForPath(page)
    return !scope || (hasScope(opts.role, opts.scopes, scope) && !opts.lockedScopes?.includes(scope))
  }
  return componentEntries(rowsForCountry(ADMIN_ANCHORS, opts.region?.isIndia !== false, en), placeFromIndex(index, {}, open), text, en)
}
