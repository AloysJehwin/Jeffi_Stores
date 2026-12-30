// The language a message goes out in. Every send path (email, WhatsApp, SMS, push, campaign, workflow) resolves
// it here and records the one it used on its send/log row.
import { DEFAULT_LOCALE, type Locale } from './config'
import { matchLocale } from './negotiate'

export type RecipientLocaleInput = {
  /** Chosen for this one send. */
  override?: string | null
  /** The recipient's own: preferred_locale (customer, staff, store owner) or an outreach contact's language. */
  preferred?: string | null
  /** The store's locale_default. */
  storeDefault?: string | null
}

/**
 * The first of these that is set, else English. A set value we do not support is English too, not the next one
 * down: someone who asked for another language should not get the store's.
 */
export function resolveRecipientLocale({ override, preferred, storeDefault }: RecipientLocaleInput): Locale {
  const chosen = [override, preferred, storeDefault].find(value => value?.trim())
  return matchLocale(chosen) ?? DEFAULT_LOCALE
}

export type TemplateVariant = {
  slug: string
  /** `ta`, `en_US`, `hi-IN`: matched on the language. Empty means English. */
  locale?: string | null
  /** Allowed to be sent: approved by Meta, registered on DLT, or the channel needs no approval. */
  approved: boolean
}

export type PickedVariant<T> = {
  /** Null when not even an English one is approved: do not send. */
  variant: T | null
  /** The language of what goes out: record this. */
  locale: Locale
  /** True when the asked-for language had no approved variant: log it. */
  fallback: boolean
}

/** The approved variant of a template in this language, else the approved English one. */
export function pickTemplateVariant<T extends TemplateVariant>(
  variants: readonly T[],
  slug: string,
  locale: string | null | undefined,
): PickedVariant<T> {
  const wanted = matchLocale(locale) ?? DEFAULT_LOCALE
  const usable = variants.filter(v => v.slug === slug && v.approved)
  const inLanguage = (code: Locale) => usable.find(v => (v.locale ? matchLocale(v.locale) : DEFAULT_LOCALE) === code)
  const own = inLanguage(wanted)
  if (own) return { variant: own, locale: wanted, fallback: false }
  return { variant: inLanguage(DEFAULT_LOCALE) ?? null, locale: DEFAULT_LOCALE, fallback: wanted !== DEFAULT_LOCALE }
}
