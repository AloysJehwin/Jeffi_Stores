// Store content inside a message (product names, campaign copy) in the recipient's language, else the source.
// infra/docs/plans/DYNAMIC_CONTENT_I18N.md, "Messages and documents". i18n-keys: messaging.items.*
import type { Locale, Translate } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import { contentLocaleFor, localizeRows, type LocalizeSpec } from '@/lib/i18n/content/overlay'
import { ITEM_NAME } from '@/lib/i18n/content/entities/messaging'
import { recipientLocale } from '@/lib/messaging/recipient-locale'

type Row = Record<string, any>

/** Copies of `rows` with store content in `locale`; the source where nothing is translated. Never throws. */
export async function forRecipient<T extends Row>(rows: readonly T[], locale: string | null | undefined, specs: readonly LocalizeSpec[]): Promise<T[]> {
  if (!rows.length || !locale) return rows as T[]
  try {
    return await localizeRows(rows, await contentLocaleFor(locale), specs)
  } catch {
    return rows as T[]
  }
}

export async function oneForRecipient<T extends Row>(row: T, locale: string | null | undefined, specs: readonly LocalizeSpec[]): Promise<T> {
  return (await forRecipient([row], locale, specs))[0]
}

/** "A, B, C and 2 more": in the recipient's words with `t` (messaging namespace), else English. */
export function listNames(names: readonly (string | null | undefined)[], t?: Translate, shown = 3): string {
  const clean = names.map(n => (n ?? '').trim()).filter(Boolean)
  const list = clean.slice(0, shown).join(', ')
  const more = clean.length - shown
  if (more <= 0) return list
  return t ? t('items.more', { list, count: more }) : `${list} and ${more} more`
}

export type CustomerLines<T> = {
  locale: Locale
  /** The lines with names in the customer's language: for the email, which always goes in it. */
  items: T[]
  /** WhatsApp / SMS / push value: `value` fills the English template, `localized` a translated one. */
  names: (key?: string, shown?: number) => { value: string; localized?: string }
  /** The same for one line (index 0: the first). */
  one: (index?: number, key?: string) => { value: string; localized?: string }
}

/**
 * A campaign's or notice's product lines for one customer. WhatsApp falls back to the approved English
 * template when theirs is not approved, so the message values come in English too.
 */
export async function customerLines<T extends Row>(
  items: readonly T[],
  person: { preferred_locale?: string | null },
  specs: readonly LocalizeSpec[] = ITEM_NAME
): Promise<CustomerLines<T>> {
  const locale = await recipientLocale({ preferred: person.preferred_locale ?? null })
  const [mine, english, t] = await Promise.all([
    forRecipient(items, locale, specs),
    locale === 'en' ? null : forRecipient(items, 'en', specs),
    locale === 'en' ? null : getTranslator(locale, 'messaging').catch(() => null),
  ])
  return {
    locale,
    items: mine,
    names(key = 'name', shown = 3) {
      if (!english) return { value: listNames(mine.map(i => i[key]), undefined, shown) }
      return { value: listNames(english.map(i => i[key]), undefined, shown), localized: listNames(mine.map(i => i[key]), t ?? undefined, shown) }
    },
    one(index = 0, key = 'name') {
      const own = String(mine[index]?.[key] ?? '').trim()
      if (!english) return { value: own }
      return { value: String(english[index]?.[key] ?? '').trim(), localized: own }
    },
  }
}
