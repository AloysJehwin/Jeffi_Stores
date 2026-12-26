export type AdminSearchKind = 'page' | 'tab' | 'action' | 'component'

/** A URL-addressable tab or sub-section of an admin page. */
export interface AdminPageTab {
  id: string
  label: string
  /** Defaults to `${pageHref}?tab=${id}`. Set it when the tab lives on another param or path. */
  href?: string
  /** Extra gate on top of the page's own, for tabs the page shows only with this scope. */
  scope?: string
  /** Shown when the admin holds any one of these. */
  anyScope?: string[]
  /** A tab its page shows only to stores in India. */
  indiaOnly?: true
  /** A tab its page shows only to stores in Europe (isEuropeanStore). */
  europeOnly?: true
  keywords?: string[]
}

/** One searchable destination, already filtered to what the admin can open. */
export interface AdminSearchEntry {
  id: string
  kind: AdminSearchKind
  label: string
  /** Admin path without the host prefix; the client applies ap(). */
  href: string
  group?: string
  /** The page a tab belongs to; for a component, page › tab › section. */
  parent?: string
  /** A component's #c= id on its page (lib/admin/search/anchors.ts). */
  anchor?: string
  /** The anchor of the section a component sits in. */
  section?: string
  keywords?: string[]
  /** Keyboard combo from Site Controls (e.g. "mod+shift+p"). */
  shortcut?: string
  /** The store's plan doesn't include this page; it opens the upgrade screen. */
  locked?: boolean
}

export interface AdminEntityHit {
  id: string
  label: string
  sublabel?: string
  href: string
}

export interface AdminEntityGroup {
  type: string
  label: string
  items: AdminEntityHit[]
}
