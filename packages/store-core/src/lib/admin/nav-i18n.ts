import { groupShortLabel } from '@/lib/admin/nav'
import { SETTINGS_HUB_TABS } from '@/lib/admin/settings-hub'
import type { AdminSearchEntry } from '@/lib/admin/search/types'

// Nav and search data stay English (identity keys, tests); these return copies in the admin's language.
// A label with no key in the catalog (brand and product names) keeps its English. `t` is admin.core.
// i18n-keys: admin.core.nav.items.*
// i18n-keys: admin.core.nav.groups.*
// i18n-keys: admin.core.nav.groupShort.*
// i18n-keys: admin.core.search.tabs.*
// i18n-keys: admin.core.search.actions.*
// i18n-keys: admin.core.settings.tabs.*

type Translator = { (key: string): string; has(key: string): boolean }

/** iconKey: the English label the icon is looked up by. */
export type LocalizedSearchEntry = AdminSearchEntry & { iconKey?: string }

const HUB_TAB_ID = 'tab:/admin/settings:'

/** 'Orders & fulfilment' -> 'ordersFulfilment' */
function keyOf(text: string): string {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w))
    .join('')
}

function word(t: Translator, at: string, english: string, name = english): string {
  const key = `${at}.${keyOf(name)}`
  return t.has(key) ? t(key) : english
}

export function localizedNavLabel(t: Translator, english: string): string {
  const tab = SETTINGS_HUB_TABS.find(x => x.label === english)
  return tab ? word(t, 'settings.tabs', english, tab.id) : word(t, 'nav.items', english)
}

/** `group` stays English; `groupLabel` and `groupShort` are what the sidebar shows. */
export function localizeNavLinks<L extends { label: string; group?: string }>(links: L[], t: Translator) {
  return links.map(link => {
    const short = `nav.groupShort.${keyOf(link.group || '')}`
    return {
      ...link,
      label: word(t, 'nav.items', link.label),
      iconKey: link.label,
      ...(link.group
        ? { groupLabel: word(t, 'nav.groups', link.group), groupShort: t.has(short) ? t(short) : groupShortLabel(link.group) }
        : {}),
    }
  })
}

export function localizeSearchEntries(entries: AdminSearchEntry[], t: Translator): LocalizedSearchEntry[] {
  return entries.map(entry => {
    let label: string
    if (entry.id.startsWith(HUB_TAB_ID)) label = word(t, 'settings.tabs', entry.label, entry.id.slice(HUB_TAB_ID.length))
    else if (entry.kind === 'action') label = word(t, 'search.actions', entry.label, entry.id.slice('action:'.length))
    else label = word(t, entry.kind === 'tab' ? 'search.tabs' : 'nav.items', entry.label)
    const group = entry.group && word(t, 'nav.groups', entry.group)
    const parent = entry.parent && localizedNavLabel(t, entry.parent)
    // The English words stay searchable.
    const english = [[entry.label, label], [entry.parent, parent], [entry.group, group]].flatMap(([en, shown]) => (en && en !== shown ? [en] : []))
    return {
      ...entry,
      label,
      ...(group ? { group } : {}),
      ...(parent ? { parent } : {}),
      ...(english.length ? { keywords: [...(entry.keywords || []), ...english] } : {}),
      iconKey: entry.kind === 'tab' ? entry.parent || entry.label : entry.label,
    }
  })
}
