import { getTranslations } from 'next-intl/server'
import { translatorFor, type Translate } from '@jeffi/i18n'
import { loadMessages } from '@jeffi/i18n/load'
import { SURFACES, type IntlApp } from '@/lib/i18n/surfaces'

// Label lookups for component search entries (anchors.ts componentEntries), shared by the admin and controller builders.

const english = new Map<IntlApp, Promise<Translate>>()

/** English for the app's namespaces, loaded once per process. */
export function englishFor(app: IntlApp): Promise<Translate> {
  if (!english.has(app)) english.set(app, loadMessages('en', SURFACES[app].namespaces).then(m => translatorFor('en', m)))
  return english.get(app)!
}

/** The request's language, then English (kept as keywords, so English words find a translated label). */
export async function anchorText(app: IntlApp) {
  const [t, en] = await Promise.all([getTranslations(), englishFor(app)])
  return {
    text: (key: string) => (t.has(key) ? t(key) : null),
    english: (key: string) => (en.has(key) ? en(key) : null),
  }
}
