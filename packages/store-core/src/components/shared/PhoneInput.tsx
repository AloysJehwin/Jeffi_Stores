'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLocale } from 'next-intl'
import { countryWords, ltrText } from '@jeffi/i18n'
import Select, { SEARCH_FROM } from '@/components/ui/Select'
import { PHONE_COUNTRIES, dropTrunkPrefix, phoneCountry, splitPhone, type PhoneCountry } from '@/lib/shared/phone'

// A country picker and a national number, kept as E.164 ('+4915123456789'). The default picker is the kit's Select with
// its search, drawn like the address form's country field; the controller wizard passes its own picker and error line.
// No words of its own: callers pass the picker's name and any message.

export interface PhonePickerProps {
  value: string
  onChange: (iso: string) => void
  countries: readonly PhoneCountry[]
  /** A country's name in the reader's language. */
  nameOf: (c: PhoneCountry) => string
}

export interface PhoneInputProps {
  value: string
  onChange: (e164: string) => void
  /** Country of a value without '+', usually the store's. India when not given. */
  defaultCountry?: string
  /** Limit the picker to these ISO codes (e.g. ['IN'] where an Indian number is required). */
  countries?: string[]
  id?: string
  required?: boolean
  autoFocus?: boolean
  className?: string
  /** Classes for the number input, to match the surrounding form. */
  inputClassName?: string
  /** The same for the default picker, its width included. */
  selectClassName?: string
  /** Accessible name of the default picker. */
  countryLabel?: string
  /** The country's sample number as the placeholder. */
  showExample?: boolean
  describedBy?: string
  /** Draws the picker in place of the default one. */
  picker?: (p: PhonePickerProps) => ReactNode
  /** Shown under the field while the number's length is wrong for its country. */
  lengthError?: (country: PhoneCountry, name: string) => ReactNode
}

const selectClass =
  'w-32 px-3 py-3 max-md:h-control max-md:py-0 border border-border-secondary rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500'
const inputClass =
  'min-w-0 flex-1 px-4 py-3 max-md:h-control max-md:py-0 border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500'

const maxNational = (c: PhoneCountry) => (c.len ? Math.max(...c.len) : 15 - c.code.length)

/** Whether a national number has a length its country uses; any within E.164's 8 to 15 digits where none is known. */
export function fitsCountry(c: PhoneCountry, national: string): boolean {
  return c.len ? c.len.includes(national.length) : c.code.length + national.length >= 8
}

/** What was typed or pasted, as the national digits of `c`: its code and one trunk prefix come off. */
export function typedNational(text: string, c: PhoneCountry): string {
  let n = text.replace(/\D/g, '')
  const intl = /^\D*\+/.test(text) || n.startsWith('00')
  if (n.startsWith('00')) n = n.slice(2)
  const max = maxNational(c)
  if (n.startsWith(c.code) && (intl || n.length > max)) n = n.slice(c.code.length)
  return dropTrunkPrefix(n, c.iso).slice(0, max)
}

export default function PhoneInput({
  value,
  onChange,
  defaultCountry,
  countries,
  id,
  required,
  autoFocus,
  className = '',
  inputClassName,
  selectClassName,
  countryLabel,
  showExample,
  describedBy,
  picker,
  lengthError,
}: PhoneInputProps) {
  const locale = useLocale()
  // Node and the browser name a few places differently (Hong Kong, Macao, …), so the page drawn on the server has the
  // table's own names; the reader's language comes once the page has mounted.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const names = useMemo(() => {
    if (!mounted) return null
    try {
      return new Intl.DisplayNames([locale], { type: 'region' })
    } catch {
      return null
    }
  }, [locale, mounted])
  const nameOf = (c: PhoneCountry) => names?.of(c.iso) ?? c.name
  const options = PHONE_COUNTRIES.filter(c => !countries || countries.includes(c.iso))
  const initial = splitPhone(value, defaultCountry)
  const [iso, setIso] = useState(initial.country.iso)
  const [national, setNational] = useState(initial.national)
  // Follow outside changes (e.g. a form prefilled after load) without fighting the user's typing.
  useEffect(() => {
    const next = splitPhone(value, iso)
    if (`+${next.country.code}${next.national}` !== `+${phoneCountry(iso).code}${national}`) {
      setIso(next.country.iso)
      setNational(next.national)
    }
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps

  const country = phoneCountry(iso)
  const emit = (c: PhoneCountry, n: string) => onChange(n ? `+${c.code}${n}` : '')
  const pick = (next: string) => {
    setIso(next)
    emit(phoneCountry(next), national)
  }
  const ok = !national || fitsCountry(country, national)
  return (
    <div className={className}>
      <div className="flex gap-2">
        {picker ? (
          picker({ value: iso, onChange: pick, countries: options, nameOf })
        ) : (
          <Select
            aria-label={countryLabel}
            className="shrink-0"
            triggerClassName={`ui-input flex items-center justify-between text-start ${selectClassName ?? selectClass}`}
            value={iso}
            onChange={pick}
            options={options
              .map(c => ({ value: c.iso, label: nameOf(c), short: c.iso, suffix: ltrText(`+${c.code}`, locale), search: countryWords(c.iso) }))
              .sort((a, b) => a.label.localeCompare(b.label, locale))}
            searchable={options.length >= SEARCH_FROM}
            autoComplete="tel-country-code"
            fromAutofill={text => splitPhone(`+${text.replace(/\D/g, '')}`, iso).country.iso}
          />
        )}
        <input
          id={id}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          required={required}
          autoFocus={autoFocus}
          value={national}
          placeholder={showExample ? country.example : undefined}
          aria-invalid={!ok}
          aria-describedby={describedBy}
          onChange={e => {
            const n = typedNational(e.target.value, country)
            setNational(n)
            emit(country, n)
          }}
          className={`ui-input ${inputClassName ?? inputClass}`}
        />
      </div>
      {!ok && lengthError?.(country, nameOf(country))}
    </div>
  )
}
