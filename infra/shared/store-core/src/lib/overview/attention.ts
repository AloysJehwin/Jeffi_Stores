// One "needs attention" row in an overview; built by lib/overviews, rendered by the kit's AttentionList.
export interface AttentionItem {
  key: string
  severity: 'critical' | 'warning' | 'info'
  title: string
  sub?: string
  href?: string
  /** The parts `title` and `sub` were built from, so a reader can word them in their own language. */
  count?: number
  percent?: number
  names?: string
  more?: number
  /** Keys under `admin.core` `attention.*` that word `title` and `sub` in the reader's language, with their values.
   *  `title` and `sub` stay as the English fallback (and for exports and the assistant). */
  i18n?: { title: string; sub?: string; params?: Record<string, string | number> }
}
