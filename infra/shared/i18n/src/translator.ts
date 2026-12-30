// ICU translation over a message tree, for code outside next-intl (services, emails, documents, Expo).
import { createTranslator } from 'use-intl/core'
import { TIME_ZONE, asLocale } from './config'
import type { Messages } from './messages'

// `common` is shared vocabulary, so a key may wait for its first user. i18n-keys: common.*
export type MessageValues = Record<string, string | number | boolean | Date | null | undefined>
type TagValues = Record<string, string | number | ((chunks: string) => string)>

export type Translate = {
  (key: string, values?: MessageValues): string
  /** For messages with tags, as a string. Escape any value that goes into HTML. */
  markup(key: string, values?: TagValues): string
  raw(key: string): unknown
  has(key: string): boolean
}

const reported = new Set<string>()

export function warnOnce(message: string): void {
  if (reported.has(message)) return
  reported.add(message)
  console.warn(`[i18n] ${message}`)
}

/** Shared with the next-intl request config: a bad message never takes a page down. */
export function onIntlError(error: { message: string }): void {
  warnOnce(error.message)
}

export function translatorFor(
  locale: string,
  messages: Messages,
  namespace?: string,
  options: { timeZone?: string } = {},
): Translate {
  return createTranslator({
    locale: asLocale(locale),
    messages,
    namespace,
    timeZone: options.timeZone ?? TIME_ZONE,
    onError: onIntlError,
  } as never) as unknown as Translate
}
