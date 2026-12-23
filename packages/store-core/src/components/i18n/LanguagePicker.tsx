'use client'

import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslations } from 'next-intl'
import { Check, ChevronDown, Search } from 'lucide-react'
import { LOCALE_INFO, isLocale, type Locale } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { fieldInputCls } from '@/components/admin/kit/form'
import Popover from '@/components/ui/Popover'

/** From this many languages a list gets a search: in the field for a picker, above the list for the others. */
export const SEARCH_FROM = 12

export interface LanguageNames {
  /** The name shown for a language; its own name by default. */
  nameOf?: (code: Locale) => string
  /** A second line under it; the English name where that differs, by default. */
  hintOf?: (code: Locale) => string | undefined
}

const ownName = (code: Locale) => LOCALE_INFO[code].label
const englishName = (code: Locale) => (LOCALE_INFO[code].english !== LOCALE_INFO[code].label ? LOCALE_INFO[code].english : undefined)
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

type PickerProps = LanguageNames & {
  codes: readonly Locale[]
  value: string
  onChange: (code: Locale) => void
  id?: string
  label?: string
  disabled?: boolean
  sm?: boolean
  /** From how many languages the field searches. */
  searchFrom?: number
}

/** A language field: the kit select for a short list; for a long one, a field that searches as you type with the list
 *  attached below it. */
export default function LanguagePicker({ searchFrom = SEARCH_FROM, nameOf = ownName, hintOf = englishName, ...props }: PickerProps) {
  const { codes, value, onChange, id, label, disabled, sm } = props
  if (codes.length >= searchFrom) return <SearchField {...props} nameOf={nameOf} hintOf={hintOf} />
  return (
    <AdminSelect
      id={id}
      label={label}
      value={value}
      disabled={disabled}
      sm={sm}
      onChange={next => isLocale(next) && onChange(next)}
      options={codes.map(code => ({ value: code, label: nameOf(code), hint: hintOf(code) }))}
    />
  )
}

function SearchField({ codes, value, onChange, id, label, disabled, sm, nameOf, hintOf }: Omit<PickerProps, 'searchFrom'> & Required<LanguageNames>) {
  const t = useTranslations('ui')
  const auto = useId()
  const field = id ?? auto
  const box = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [hi, setHi] = useState(0)
  const matches = matchLanguages(codes, query, { nameOf, hintOf })
  const current = isLocale(value) && codes.includes(value) ? nameOf(value) : ''

  const show = () => {
    setQuery('')
    setHi(Math.max(0, codes.indexOf(value as Locale)))
    setOpen(true)
  }
  const pick = (code: Locale | undefined) => {
    if (!code) return
    setOpen(false)
    setQuery('')
    onChange(code)
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) return show()
      if (matches.length) setHi(i => (i + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length)
    } else if (e.key === 'Enter' && open) {
      e.preventDefault()
      pick(matches[hi])
    } else if (e.key === 'Escape' && open) {
      // Closes only the list, not a dialog around it.
      e.stopPropagation()
      setOpen(false)
    }
  }

  return (
    <div>
      {label && (
        <label htmlFor={field} className="mb-2 block text-sm font-medium text-foreground-secondary">
          {label}
        </label>
      )}
      <div ref={box} className="relative">
        <input
          id={field}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${field}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open && matches[hi] ? `${field}-${matches[hi]}` : undefined}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          value={open ? query : current}
          placeholder={current || t('languagePicker.search')}
          onFocus={show}
          onClick={() => !open && show()}
          onBlur={() => setOpen(false)}
          onKeyDown={onKey}
          onChange={e => {
            setQuery(e.target.value)
            setHi(0)
            setOpen(true)
          }}
          className={`${sm ? fieldInputCls.replace('field-md', 'field-sm') : fieldInputCls} pe-9`}
        />
        <ChevronDown aria-hidden className={`pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </div>
      <Popover
        as="ul"
        open={open}
        anchor={box}
        placement="bottom-start"
        sameWidth
        fit
        onDismiss={() => setOpen(false)}
        id={`${field}-list`}
        role="listbox"
        aria-label={label}
        className="max-h-[280px] overflow-y-auto rounded-lg border border-border-default bg-surface-elevated py-1 shadow-xl"
      >
        {!matches.length && <li role="presentation" className="px-4 py-2 text-sm text-foreground-muted">{t('languagePicker.noMatch')}</li>}
        {matches.map((code, i) => {
          const name = nameOf(code)
          const hint = hintOf(code)
          return (
            <li
              key={code}
              id={`${field}-${code}`}
              role="option"
              aria-selected={code === value}
              onMouseDown={e => e.preventDefault()}
              onClick={() => pick(code)}
              onMouseEnter={() => setHi(i)}
              className={`flex cursor-pointer items-center justify-between gap-2 text-sm max-md:min-h-11 ${sm ? 'px-3 py-1.5' : 'px-4 py-2'}
                ${i === hi ? 'bg-accent-50 text-accent-700 dark:bg-accent-900/20 dark:text-accent-300' : 'text-foreground-secondary'}
                ${code === value ? 'font-semibold text-accent-600 dark:text-accent-400' : ''}`}
            >
              <span className="min-w-0">
                <span lang={name === LOCALE_INFO[code].label ? code : undefined} className="block truncate">{name}</span>
                {hint && <span className="block truncate text-[10px] text-foreground-muted">{hint}</span>}
              </span>
              {code === value && <Check aria-hidden className="h-4 w-4 shrink-0 text-accent-500" />}
            </li>
          )
        })}
      </Popover>
    </div>
  )
}

/** A search box for a long list of languages, filtered with matchLanguages; nothing for a short list. */
export function LanguageFilter({ count, value, onChange, className = '', searchFrom = SEARCH_FROM }: {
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
        className={`${fieldInputCls} ps-9`}
      />
    </div>
  )
}
