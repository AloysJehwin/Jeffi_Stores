import type { AdminSearchEntry } from '@/lib/admin/search/types'
import type { ControllerNavLink } from '@controller/lib/controller-nav'

// Sidebar and search words by href and id; the English in lib/controller-nav.ts and lib/search stays the fallback.
// i18n-keys: controller.console.nav.*
// i18n-keys: controller.console.navGroups.*
// i18n-keys: controller.console.navGroupShort.*
// i18n-keys: controller.console.searchTabs.*
// i18n-keys: controller.console.searchActions.*

type Translate = { (key: string): string; has(key: string): boolean }

const camel = (raw: string): string => {
  const s = raw.replace(/^[^A-Za-z0-9]+/, '').replace(/[^A-Za-z0-9]+([A-Za-z0-9])?/g, (_, c: string | undefined) => (c ?? '').toUpperCase())
  return s.charAt(0).toLowerCase() + s.slice(1)
}

const pageKey = (href: string) => camel(href) || 'overview'

const pick = (t: Translate, key: string, fallback: string) => (t.has(key) ? t(key) : fallback)

export const navLabel = (t: Translate, href: string, fallback: string) => pick(t, `nav.${pageKey(href)}`, fallback)

export const groupLabel = (t: Translate, group: string) => pick(t, `navGroups.${camel(group)}`, group)

const groupShort = (t: Translate, group: string) => {
  const key = `navGroupShort.${camel(group)}`
  return t.has(key) ? { groupShort: t(key) } : {}
}

/** The sidebar keeps `group` as the English identity and picks icons by `iconKey`. */
export const localizeLinks = (t: Translate, links: ControllerNavLink[]) =>
  links.map(l => ({
    ...l,
    label: navLabel(t, l.href, l.label),
    iconKey: l.label,
    ...(l.group ? { groupLabel: groupLabel(t, l.group), ...groupShort(t, l.group) } : {}),
  }))

export function localizeSearchEntries(t: Translate, entries: AdminSearchEntry[]): AdminSearchEntry[] {
  return entries.map(e => {
    const [kind, ...rest] = e.id.split(':')
    const group = e.group ? { group: groupLabel(t, e.group) } : {}
    if (kind === 'page') return { ...e, ...group, label: navLabel(t, rest[0], e.label) }
    if (kind === 'tab') {
      const [page, tab] = rest
      return {
        ...e,
        ...group,
        label: pick(t, `searchTabs.${pageKey(page)}.${camel(tab)}`, e.label),
        ...(e.parent ? { parent: navLabel(t, page, e.parent) } : {}),
      }
    }
    return { ...e, ...group, label: pick(t, `searchActions.${camel(rest[0])}`, e.label) }
  })
}
