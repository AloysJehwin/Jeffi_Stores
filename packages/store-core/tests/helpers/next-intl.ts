// Stands in for next-intl in every test: English from the real catalogs, with no provider or request. Both setup
// files mock it, so a test of the real thing calls vi.unmock('next-intl') (and 'next-intl/server').
// India's words by default; storeAbroad() switches to a store abroad's (the overlay in messages/en/intl).
import fs from 'node:fs'
import path from 'node:path'
import { createElement, Fragment, type ReactNode } from 'react'
import { TIME_ZONE, mergeTrees, nestNamespace, translatorFor, withOverlay, type Messages, type Translate } from '@jeffi/i18n'

const dir = path.resolve(__dirname, '../../../i18n/messages/en')
const catalogs: { india?: Messages; abroad?: Messages } = {}
let abroad = false
const translators = new Map<string, Translate>()

function read(folder: string): Messages {
  return fs.readdirSync(folder)
    .filter(file => file.endsWith('.json'))
    .reduce<Messages>((tree, file) => mergeTrees(tree, nestNamespace(file.slice(0, -5), JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8')))), {})
}

function english(): Messages {
  const india = (catalogs.india ??= read(dir))
  return abroad ? (catalogs.abroad ??= withOverlay(india, read(path.join(dir, 'intl')))) : india
}

/** The words of a store outside India from here on; storeAbroad(false) goes back to India's. */
export function storeAbroad(on = true): void {
  abroad = on
  translators.clear()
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
