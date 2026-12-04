import { DEFAULT_LOCALE, isLocale, type Locale } from './config'

export type NegotiationInput = {
  /** The signed-in person's saved preference. */
  user?: string | null
  /** The language switcher's cookie. */
  cookie?: string | null
  acceptLanguage?: string | null
  /** The store's default language. */
  store?: string | null
  /** Languages on offer. All supported ones when omitted. */
  enabled?: readonly string[] | null
}

/** A tag such as `hi-IN` or `HI` as a supported locale, or null. */
export function matchLocale(tag: string | null | undefined, enabled?: readonly string[] | null): Locale | null {
  if (!tag) return null
  const base = tag.trim().toLowerCase().split(/[-_]/)[0]
  if (!isLocale(base)) return null
  if (enabled && !enabled.includes(base)) return null
  return base
}

/** The tags of an Accept-Language header, best first. */
export function parseAcceptLanguage(header: string | null | undefined): string[] {
  if (!header) return []
  return header
    .slice(0, 1000)
    .split(',')
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(';')
      const q = params.map(p => /^\s*q=([\d.]+)\s*$/.exec(p)?.[1]).find(Boolean)
      return { tag: tag.trim(), q: q === undefined ? 1 : Number(q), index }
    })
    .filter(e => e.tag && e.tag !== '*' && e.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index)
    .map(e => e.tag)
}

/** First usable of: the person's preference, cookie, Accept-Language, store default, English. */
export function negotiateLocale({ user, cookie, acceptLanguage, store, enabled }: NegotiationInput): Locale {
  const explicit = matchLocale(user, enabled) ?? matchLocale(cookie, enabled)
  if (explicit) return explicit
  for (const tag of parseAcceptLanguage(acceptLanguage)) {
    const match = matchLocale(tag, enabled)
    if (match) return match
  }
  return matchLocale(store, enabled) ?? matchLocale(enabled?.[0]) ?? DEFAULT_LOCALE
}
