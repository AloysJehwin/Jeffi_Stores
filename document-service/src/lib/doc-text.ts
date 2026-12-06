// Words and dates for the language a document goes out in (docs/plans/I18N.md). English output is unchanged:
// each renderer keeps its own English date style and layout.
import {
  DEFAULT_LOCALE, createFormatters, matchLocale, nestNamespace, resolveRecipientLocale, translatorFor,
  type Locale, type MessageValues, type Translate,
} from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import english from '../../../packages/i18n/messages/en/documents.json'

export interface DocText {
  locale: Locale
  /** Not English: Latin-only layout choices (tracking, fixed heights) do not apply. */
  local: boolean
  t: Translate
  /** Statutory wording: the English the law names, with the translation after it. */
  both(key: string, values?: MessageValues): string
  /** `english` is the renderer's own English style; other languages use `options` (day, short month, year). */
  date(value: Date | string | number, english: () => string, options?: Intl.DateTimeFormatOptions): string
}

function build(locale: Locale, t: Translate, en: Translate): DocText {
  const local = locale !== DEFAULT_LOCALE
  return {
    locale,
    local,
    t,
    both(key, values) {
      const source = en(key, values)
      const own = local ? t(key, values) : source
      return own === source ? source : `${source} / ${own}`
    },
    date(value, englishStyle, options) {
      return local ? createFormatters(locale).date(value, options) : englishStyle()
    },
  }
}

const inEnglish = translatorFor(DEFAULT_LOCALE, nestNamespace('documents', english), 'documents')

export const ENGLISH_TEXT: DocText = build(DEFAULT_LOCALE, inEnglish, inEnglish)

export async function docText(locale?: string | null): Promise<DocText> {
  const target = matchLocale(locale) ?? DEFAULT_LOCALE
  if (target === DEFAULT_LOCALE) return ENGLISH_TEXT
  return build(target, await getTranslator(target, 'documents'), inEnglish)
}

/** What a row carries about its document's language, selected with the row itself (`localeColumns`). */
export interface LocaleFields {
  /** Asked for on this one render. */
  locale?: string | null
  recipient_locale?: string | null
  store_locale?: string | null
}

/** The recipient's language over the store's `locale_default`; never the language of whoever asked. */
export const documentLocale = (row: LocaleFields): Locale =>
  resolveRecipientLocale({ override: row.locale, preferred: row.recipient_locale, storeDefault: row.store_locale })

/** SELECT columns behind LocaleFields. `userMatch` is a constant condition on users naming the recipient. */
export const localeColumns = (userMatch?: string) =>
  [
    userMatch ? `(SELECT preferred_locale FROM users WHERE ${userMatch} AND preferred_locale IS NOT NULL LIMIT 1) AS recipient_locale` : null,
    `(SELECT value FROM site_settings WHERE key = 'locale_default') AS store_locale`,
  ].filter(Boolean).join(', ')

/** Quotations are mailed to the consignee, else the buyer. */
export const QUOTATION_RECIPIENT = `LOWER(users.email) = LOWER(COALESCE(NULLIF(quotations.consignee_email, ''), quotations.buyer_email))`
