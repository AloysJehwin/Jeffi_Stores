// Message trees: English fallback, the regional overlay and namespace nesting. Platform neutral.
import { DEFAULT_LOCALE, LOCALE_INFO, isLocale } from './config'

export type Messages = { [key: string]: string | Messages }

function isTree(value: unknown): value is Messages {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** English with the translation over it, plus the key paths the translation lacks. */
export function mergeWithFallback(
  english: Messages,
  translation: Messages | null | undefined,
  prefix = '',
): { messages: Messages; missing: string[] } {
  const messages: Messages = {}
  const missing: string[] = []
  for (const [key, source] of Object.entries(english)) {
    const path = prefix ? `${prefix}.${key}` : key
    const own = translation?.[key]
    if (isTree(source)) {
      const child = mergeWithFallback(source, isTree(own) ? own : undefined, path)
      messages[key] = child.messages
      missing.push(...child.missing)
    } else if (typeof own === 'string' && own !== '') {
      messages[key] = own
    } else {
      messages[key] = source
      missing.push(path)
    }
  }
  return { messages, missing }
}

/** Outside India the catalogs read the overlay (messages/en/intl/<namespace>.json): the English texts that name GST,
 *  PIN codes or UPI, written neutrally. No region, or India, reads the catalogs as they are. */
export type CopyRegion = { readonly isIndia: boolean }

export const readsOverlay = (region: CopyRegion | null | undefined): boolean => region?.isIndia === false

/** A language translated from India's English (an Indian Intl tag): its text for an overlay key names the same things. */
export function translatedFromIndia(locale: string): boolean {
  return isLocale(locale) && locale !== DEFAULT_LOCALE && /-IN(?:-|$)/.test(LOCALE_INFO[locale].intl)
}

/** `base` with the overlay's texts over it. Only keys `base` has; without an overlay, `base` itself. */
export function withOverlay(base: Messages, overlay: Messages | null | undefined): Messages {
  if (!overlay) return base
  const out: Messages = { ...base }
  for (const [key, value] of Object.entries(overlay)) {
    const current = base[key]
    if (isTree(current) && isTree(value)) out[key] = withOverlay(current, value)
    else if (typeof current === 'string' && typeof value === 'string' && value !== '') out[key] = value
  }
  return out
}

/**
 * One namespace as `locale` reads it: the translation over English, English under any gap. With an overlay (a store
 * abroad) English reads neutrally, and a language translated from India's English takes the overlay's English for
 * those keys rather than its own "GST". `missing`: the keys the translation lacks.
 */
export function mergeCatalog(
  locale: string,
  english: Messages,
  translation: Messages | null | undefined,
  overlay?: Messages | null,
): { messages: Messages; missing: string[] } {
  const neutral = withOverlay(english, overlay)
  if (locale === DEFAULT_LOCALE) return { messages: neutral, missing: [] }
  const { messages, missing } = mergeWithFallback(neutral, translation)
  return { messages: translatedFromIndia(locale) ? withOverlay(messages, overlay) : messages, missing }
}

/** `admin.orders` content as { admin: { orders: content } }. */
export function nestNamespace(namespace: string, content: Messages | string): Messages {
  return namespace.split('.').reduceRight<Messages | string>((inner, part) => ({ [part]: inner }), content) as Messages
}

export function mergeTrees(base: Messages, over: Messages): Messages {
  const out: Messages = { ...base }
  for (const [key, value] of Object.entries(over)) {
    const current = out[key]
    out[key] = isTree(value) && isTree(current) ? mergeTrees(current, value) : value
  }
  return out
}

/** Only the named parts of a loaded tree (a catalog, a group in it, or one text), in the same shape. */
export function pickNamespaces(messages: Messages, namespaces: readonly string[]): Messages {
  return [...new Set(namespaces)].reduce<Messages>((out, namespace) => {
    const content = namespace.split('.').reduce<Messages | string | undefined>((node, part) => (isTree(node) ? node[part] : undefined), messages)
    return content === undefined ? out : mergeTrees(out, nestNamespace(namespace, content))
  }, {})
}
