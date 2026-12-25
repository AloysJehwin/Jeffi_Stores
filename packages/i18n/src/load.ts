// Server-side catalog loading, the same in Next, tsx services and vitest. Not for client or Metro bundles.
import { DEFAULT_LOCALE, asLocale, localeStatus, type Locale } from './config'
import { mergeCatalog, mergeTrees, nestNamespace, readsOverlay, type CopyRegion, type Messages } from './messages'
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

// Most namespaces have no overlay; a failed import is not cached by the runtime, so it is remembered here.
const withoutOverlay = new Set<string>()

/** The neutral English a store abroad reads over `namespace`; null where the namespace needs none. */
async function readOverlay(namespace: string): Promise<Messages | null> {
  if (withoutOverlay.has(namespace) || !NAMESPACE_RE.test(namespace)) return null
  try {
    const loaded = await import(`../messages/en/intl/${namespace}.json`)
    return (loaded.default ?? loaded) as Messages
  } catch {
    withoutOverlay.add(namespace)
    return null
  }
}

/** One namespace file with English under any gap, or null when no such file exists in English. */
async function readNamespace(locale: Locale, namespace: string, abroad: boolean): Promise<Messages | null> {
  const english = await readCatalog(DEFAULT_LOCALE, namespace)
  if (!english) return null
  const overlay = abroad ? await readOverlay(namespace) : null
  if (locale === DEFAULT_LOCALE) return mergeCatalog(locale, english, null, overlay).messages
  const { messages, missing } = mergeCatalog(locale, english, await readCatalog(locale, namespace), overlay)
  // A beta language is still being translated: one line per file, not one per text.
  if (missing.length && localeStatus(locale) === 'beta') warnOnce(`${missing.length} ${locale} text(s) of ${namespace} not translated yet; using English`)
  else for (const key of missing) warnOnce(`no ${locale} translation for ${namespace}.${key}; using English`)
  return messages
}

/** The named namespace files as one tree, ready for a provider or translatorFor. A store abroad (`region` outside
 *  India) reads the neutral overlay; without a region, India's texts. */
export async function loadMessages(
  locale: string | null | undefined,
  namespaces: readonly string[],
  region?: CopyRegion | null,
): Promise<Messages> {
  const target = asLocale(locale)
  const abroad = readsOverlay(region)
  const trees = await Promise.all(
    namespaces.map(async namespace => {
      const content = await readNamespace(target, namespace, abroad)
      if (!content) warnOnce(`unknown namespace "${namespace}"`)
      return content ? nestNamespace(namespace, content) : {}
    }),
  )
  return trees.reduce(mergeTrees, {})
}

/** `namespace` is a catalog file or a path inside one: `email.order`, `email.order.subject`. `region` as loadMessages. */
export async function getTranslator(locale: string | null | undefined, namespace: string, region?: CopyRegion | null): Promise<Translate> {
  const target = asLocale(locale)
  const abroad = readsOverlay(region)
  const parts = namespace.split('.')
  for (let length = parts.length; length > 0; length--) {
    const file = parts.slice(0, length).join('.')
    const content = await readNamespace(target, file, abroad)
    if (content) return translatorFor(target, nestNamespace(file, content), namespace)
  }
  warnOnce(`unknown namespace "${namespace}"`)
  return translatorFor(target, {}, namespace)
}
