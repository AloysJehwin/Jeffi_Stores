import { INDIA_REGION, currencySymbol } from '@jeffi/i18n'
import type { AdminSearchEntry } from './types'

// Component links: one titled section or labelled field on a page, found by infra/scripts/component-anchors.mjs, opened at
// `<page>?<tab>#c=<id>`. The hash comes after the query, so ap()'s /admin strip and the page's tab param leave it be.
// The id comes from the label's i18n key, so one link works in every language.

/** One row of the generated index (anchors.json). */
export interface AnchorRow {
  page: string
  id: string
  kind: 'section' | 'field'
  /** i18n key of the label; `text` when the label is a literal. */
  key?: string
  text?: string
  /** A wording only Indian stores show, or only stores abroad. */
  store?: 'india' | 'abroad'
  /** Tab ids around it, outermost first; the first one the page knows is its tab. */
  tabs?: string[]
  /** The section it sits in. */
  in?: string
  /** i18n key of its hint or description, searched as keywords. */
  hint?: string
}

/** Where a row opens, for a visitor who can open it. */
export interface AnchorPlace {
  href: string
  /** Page (› tab), in the visitor's language. */
  crumbs: string[]
  group?: string
}

export const ANCHOR_PARAM = 'c'
/** Fired after a client navigation to a component link, so a hash-only change is noticed. */
export const ANCHOR_GO = 'anchor:go'

export function anchorHref(href: string, id: string): string {
  return `${href.split('#')[0]}#${ANCHOR_PARAM}=${encodeURIComponent(id)}`
}

export function anchorFromHash(hash: string): string | null {
  const id = new URLSearchParams(hash.replace(/^#/, '')).get(ANCHOR_PARAM)
  return id && /^[a-z0-9-]{1,120}$/.test(id) ? id : null
}

/** Path and query of an un-prefixed href, without the hash. */
export function splitHref(href: string): { path: string; query: URLSearchParams } {
  const bare = href.split('#')[0]
  const at = bare.indexOf('?')
  return at < 0 ? { path: bare, query: new URLSearchParams() } : { path: bare.slice(0, at), query: new URLSearchParams(bare.slice(at + 1)) }
}

/** Every param of `href`'s query is in `search` (a default tab's link also matches the bare page). */
export function queryMatches(href: string, search: URLSearchParams): boolean {
  for (const [k, v] of splitHref(href).query) if (search.get(k) !== v) return false
  return true
}

/** The visible label, normalized the way the highlighter reads it from the page. */
export const normalizeLabel = (s: string) => s.replace(/\s+/g, ' ').replace(/\s*\*$/, '').trim().toLowerCase()

type Text = (key: string) => string | null

const RUPEE = currencySymbol(INDIA_REGION.currency)
const INDIAN = /\bGST|\bHSN\b|\bSAC\b|\bUPI\b|\bCOD\b|Razorpay|\bIST\b|\bIFSC\b|\bpincodes?\b|\bstate code\b|\bin India\b/i
const isIndian = (label: string) => label.includes(RUPEE) || INDIAN.test(label)
/** India-only without saying so. */
const INDIAN_SECTIONS = new Set(['site-controls-same-day'])

/**
 * The rows a store's pages can show: outside India those named after an Indian thing are left out with their fields, in
 * India those with an `abroad` text. The wallet stays, as it is charged in rupees everywhere.
 */
export function rowsForCountry(rows: AnchorRow[], isIndia: boolean, english: Text): AnchorRow[] {
  if (isIndia) return rows.filter(r => r.store !== 'abroad' && !/\.(\w+A|a)broad\./.test(r.key ?? ''))
  const label = (r: AnchorRow) => (r.key ? english(r.key) : r.text) ?? ''
  const out = new Set(rows.filter(r => r.page !== '/admin/wallet' && (r.store === 'india' || INDIAN_SECTIONS.has(r.id) || isIndian(label(r)))).map(r => `${r.page}#${r.id}`))
  return rows.filter(r => !out.has(`${r.page}#${r.id}`) && !(r.in && INDIAN_SECTIONS.has(r.in)))
}

/**
 * Search entries for the rows the visitor can open. `place` says where a row's page or tab opens (null hides it),
 * `text` is the visitor's language, `english` keeps the English words searchable.
 */
export function componentEntries(rows: AnchorRow[], place: (row: AnchorRow) => AnchorPlace | null, text: Text, english: Text): AdminSearchEntry[] {
  const byPage = new Map(rows.map(r => [`${r.page}#${r.id}`, r]))
  const labelOf = (r: AnchorRow, t: Text) => (r.key ? t(r.key) : r.text ?? null)
  const out = new Map<string, AdminSearchEntry>()
  for (const row of rows) {
    const at = place(row)
    const label = at && labelOf(row, text)
    if (!at || !label) continue
    const href = anchorHref(at.href, row.id)
    if (out.has(href)) continue
    const section = row.in ? byPage.get(`${row.page}#${row.in}`) : undefined
    const sectionLabel = section && labelOf(section, text)
    const words = [labelOf(row, english), row.hint && text(row.hint), row.hint && english(row.hint)]
    const keywords = [...new Set(words.filter((w): w is string => !!w && w !== label))]
    out.set(href, {
      id: `component:${href}`,
      kind: 'component',
      label,
      href,
      parent: [...at.crumbs, sectionLabel].filter(Boolean).join(' › '),
      anchor: row.id,
      ...(section ? { section: section.id } : {}),
      ...(at.group ? { group: at.group } : {}),
      ...(keywords.length ? { keywords } : {}),
    })
  }
  return [...out.values()]
}

/**
 * Placement from an already-filtered search index: a row on a tab opens where that tab's entry does
 * (`tab:<page>:<id>`), any other row where its page's entry does. A page the index doesn't list (an add form) opens
 * under the nearest listed page above it when `open` lets the visitor in. Locked pages and unknown tabs stay hidden.
 */
export function placeFromIndex(entries: AdminSearchEntry[], defaultTabs: Record<string, string[]> = {}, open?: (page: string) => boolean) {
  const byId = new Map(entries.map(e => [e.id, e]))
  const pages = entries.filter(e => e.kind === 'page' && !e.locked).sort((a, b) => b.href.length - a.href.length)
  return (row: AnchorRow): AnchorPlace | null => {
    const page = byId.get(`page:${row.page}`)
    for (const tab of row.tabs ?? []) {
      const e = byId.get(`tab:${row.page}:${tab}`)
      if (e) return { href: e.href, crumbs: [e.parent || '', e.label].filter(Boolean), group: e.group }
      // A default tab has no entry of its own: the bare page shows it.
      if (page && !page.locked && defaultTabs[row.page]?.includes(tab)) return { href: page.href, crumbs: [page.label], group: page.group }
    }
    if (row.tabs?.length) return null
    if (page) return page.locked ? null : { href: page.href, crumbs: [page.label], group: page.group }
    const above = open?.(row.page) ? pages.find(p => row.page.startsWith(`${p.href.split('?')[0]}/`)) : undefined
    return above ? { href: row.page, crumbs: [above.label], group: above.group } : null
  }
}
