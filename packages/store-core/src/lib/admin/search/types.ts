export type AdminSearchKind = 'page' | 'tab' | 'action'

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
  platformAdminOnly?: boolean
  ownerOnly?: boolean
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
  /** The page a tab belongs to. */
  parent?: string
  keywords?: string[]
  /** Keyboard combo from Site Controls (e.g. "mod+shift+p"). */
  shortcut?: string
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
