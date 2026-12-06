// Stands in for next-intl in every test: English from the real catalogs, with no provider or request. Both setup
// files mock it, so a test of the real thing calls vi.unmock('next-intl') (and 'next-intl/server').
import fs from 'node:fs'
import path from 'node:path'
import { createElement, Fragment, type ReactNode } from 'react'
import { TIME_ZONE, mergeTrees, nestNamespace, translatorFor, type Messages, type Translate } from '@jeffi/i18n'

let catalogs: Messages | null = null
const translators = new Map<string, Translate>()

function english(): Messages {
  if (catalogs) return catalogs
  const dir = path.resolve(__dirname, '../../../i18n/messages/en')
  catalogs = fs.readdirSync(dir)
    .filter(file => file.endsWith('.json'))
    .reduce<Messages>((tree, file) => mergeTrees(tree, nestNamespace(file.slice(0, -5), JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')))), {})
  return catalogs
}

function translator(namespace = ''): Translate {
  let found = translators.get(namespace)
  if (!found) {
    found = translatorFor('en', english(), namespace || undefined)
    translators.set(namespace, found)
  }
  return found
}

export const client = {
  useTranslations: translator,
  useLocale: () => 'en',
  useMessages: english,
  useTimeZone: () => TIME_ZONE,
  NextIntlClientProvider: ({ children }: { children?: ReactNode }) => createElement(Fragment, null, children),
}

export const server = {
  getTranslations: async (input?: string | { namespace?: string }) => translator(typeof input === 'string' ? input : input?.namespace),
  getLocale: async () => 'en',
  getMessages: async () => english(),
  getTimeZone: async () => TIME_ZONE,
  getRequestConfig: <T,>(create: T) => create,
  setRequestLocale: () => {},
}
