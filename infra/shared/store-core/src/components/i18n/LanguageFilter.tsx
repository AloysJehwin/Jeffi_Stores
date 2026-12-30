'use client'

// Search for long language lists, kept apart from LanguagePicker so a public page's link list loads no admin select.
import { useTranslations } from 'next-intl'
import { Search } from 'lucide-react'
import { LOCALE_INFO, type Locale } from '@jeffi/i18n'

/** From this many languages a list gets a search: in the field for a picker, above the list for the others. */
export const SEARCH_FROM = 12

export interface LanguageNames {
  /** The name shown for a language; its own name by default. */
  nameOf?: (code: Locale) => string
  /** A second line under it; the English name where that differs, by default. */
  hintOf?: (code: Locale) => string | undefined
}

export const ownName = (code: Locale) => LOCALE_INFO[code].label
export const englishName = (code: Locale) => (LOCALE_INFO[code].english !== LOCALE_INFO[code].label ? LOCALE_INFO[code].english : undefined)
const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** The codes whose code, own name, English name or shown names contain `query`, those with a word starting with it first. */
export function matchLanguages(codes: readonly Locale[], query: string, { nameOf = ownName, hintOf = englishName }: LanguageNames = {}): Locale[] {
  const q = fold(query.trim())
  if (!q) return [...codes]
  const first: Locale[] = []
  const rest: Locale[] = []
  for (const code of codes) {
    const text = fold([code, LOCALE_INFO[code].label, LOCALE_INFO[code].english, nameOf(code), hintOf(code) ?? ''].join(' '))
    if (text.split(/\s+/).some(word => word.startsWith(q))) first.push(code)
    else if (text.includes(q)) rest.push(code)
  }
  return [...first, ...rest]
}

/** A search box above a long list of languages, which the caller filters with matchLanguages; nothing for a short list. */
export default function LanguageFilter({ count, value, onChange, className = '', searchFrom = SEARCH_FROM }: {
  count: number
  value: string
  onChange: (query: string) => void
  className?: string
  searchFrom?: number
}) {
  const t = useTranslations('ui')
  if (count < searchFrom) return null
  return (
    <div className={`relative ${className}`}>
      <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
      <input
        type="search"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={t('languagePicker.search')}
        aria-label={t('languagePicker.search')}
        autoComplete="off"
        spellCheck={false}
        // The kit's fieldInputCls, written out so a public page loads no admin kit.
        className="field-md w-full border border-border-secondary bg-surface ps-9 text-foreground placeholder:text-foreground-muted transition-colors hover:border-border-default focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent disabled:opacity-60"
      />
    </div>
  )
}
