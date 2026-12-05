// Server-side catalog loading, the same in Next, tsx services and vitest. Not for client or Metro bundles.
import { DEFAULT_LOCALE, asLocale, type Locale } from './config'
import { mergeTrees, mergeWithFallback, nestNamespace, type Messages } from './messages'
import { translatorFor, warnOnce, type Translate } from './translator'

const NAMESPACE_RE = /^[a-z][a-zA-Z0-9-]*(\.[a-z][a-zA-Z0-9-]*)*$/

async function readCatalog(locale: Locale, namespace: string): Promise<Messages | null> {
  if (!NAMESPACE_RE.test(namespace)) return null
  try {
    const loaded = await import(`../messages/${locale}/${namespace}.json`)
    return (loaded.default ?? loaded) as Messages
  } catch {
    return null
  }
}

/** One namespace file with English under any gap, or null when no such file exists in English. */
async function readNamespace(locale: Locale, namespace: string): Promise<Messages | null> {
  const english = await readCatalog(DEFAULT_LOCALE, namespace)
  if (!english) return null
  if (locale === DEFAULT_LOCALE) return english
  const { messages, missing } = mergeWithFallback(english, await readCatalog(locale, namespace))
  for (const key of missing) warnOnce(`no ${locale} translation for ${namespace}.${key}; using English`)
  return messages
}

/** The named namespace files as one tree, ready for a provider or translatorFor. */
export async function loadMessages(locale: string | null | undefined, namespaces: readonly string[]): Promise<Messages> {
  const target = asLocale(locale)
  const trees = await Promise.all(
    namespaces.map(async namespace => {
      const content = await readNamespace(target, namespace)
      if (!content) warnOnce(`unknown namespace "${namespace}"`)
      return content ? nestNamespace(namespace, content) : {}
    }),
  )
  return trees.reduce(mergeTrees, {})
}

/** `namespace` is a catalog file or a path inside one: `email.order`, `email.order.subject`. */
export async function getTranslator(locale: string | null | undefined, namespace: string): Promise<Translate> {
  const target = asLocale(locale)
  const parts = namespace.split('.')
  for (let length = parts.length; length > 0; length--) {
    const file = parts.slice(0, length).join('.')
    const content = await readNamespace(target, file)
    if (content) return translatorFor(target, nestNamespace(file, content), namespace)
  }
  warnOnce(`unknown namespace "${namespace}"`)
  return translatorFor(target, {}, namespace)
}
