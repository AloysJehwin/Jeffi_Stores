'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Check, Search } from 'lucide-react'
import { MAX_FILTER_VALUES } from '@jeffi/list-filters/client'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

export interface CheckOption {
  value: string
  label: string
  disabled?: boolean
  /** Shown muted at the row's end (a count). */
  hint?: string
}

/**
 * A choice as rows with a check mark, for a phone: one tap per value, several (`multi`) or one (tapped again, none).
 * A search field from `searchFrom` options, and then the rows scroll inside.
 */
export function CheckList({ options, values, onChange, label, multi = true, searchFrom = 8, search, busy = false, more, max = MAX_FILTER_VALUES }: {
  options: CheckOption[]
  values: string[]
  onChange: (values: string[]) => void
  /** The field's name, for the group and its search. */
  label: string
  multi?: boolean
  searchFrom?: number
  /** The caller searches (values found on the server): the field always shows and the options come filtered. */
  search?: { value: string; onChange: (value: string) => void }
  /** The first rows are still coming. */
  busy?: boolean
  /** Under the rows: "Load more". */
  more?: ReactNode
  /** Ticks it takes (several): one more is refused with a sentence. */
  max?: number
}) {
  const t = useTranslations('admin.kit')
  const f = useStoreFormatters()
  const [full, setFull] = useState(false)
  const [needle, setNeedle] = useState('')
  const n = needle.trim().toLowerCase()
  const shown = n && !search ? options.filter(o => o.label.toLowerCase().includes(n)) : options
  const on = new Set(values)
  const long = !!search || options.length >= searchFrom
  const flip = (v: string) => {
    if (!multi) return onChange(on.has(v) ? [] : [v])
    if (!on.has(v) && values.length >= max) return setFull(true)
    setFull(false)
    onChange(on.has(v) ? values.filter(x => x !== v) : [...values, v])
  }
  return (
    <div className="space-y-1.5" data-check-list="">
      {long && (
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
          <input
            type="search"
            value={search ? search.value : needle}
            onChange={e => (search ? search.onChange(e.target.value) : setNeedle(e.target.value))}
            placeholder={t('listTools.multi.search')}
            aria-label={t('filters.values.search', { label })}
            className="field-md w-full border border-border-secondary bg-surface ps-9 text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500/40"
          />
        </div>
      )}
      <div role={multi ? 'group' : 'radiogroup'} aria-label={label} className={`divide-y divide-border-default rounded-lg border border-border-default ${long ? 'max-h-72 overflow-y-auto overscroll-contain' : ''}`}>
        {busy ? (
          <p role="status" aria-label={t('filters.values.loading')} className="flex justify-center px-3 py-3">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-accent-500 border-t-transparent" />
          </p>
        ) : (
          !shown.length && <p className="px-3 py-2 text-sm text-foreground-muted">{t('listTools.multi.none')}</p>
        )}
        {!busy && shown.map(o => {
          const sel = on.has(o.value)
          return (
            <button
              key={o.value}
              type="button"
              role={multi ? 'checkbox' : 'radio'}
              aria-checked={sel}
              disabled={o.disabled}
              onClick={() => flip(o.value)}
              className={`flex min-h-11 w-full items-center gap-3 px-3 py-1.5 text-start text-sm disabled:opacity-50 ${sel ? 'font-medium text-accent-600 dark:text-accent-400' : 'text-foreground'}`}
            >
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{o.label}</span>
              {o.hint && <span className="shrink-0 text-xs font-normal tabular-nums text-foreground-muted">{o.hint}</span>}
              <Check aria-hidden className={`h-4 w-4 shrink-0 ${sel ? 'text-accent-600 dark:text-accent-400' : 'invisible'}`} />
            </button>
          )
        })}
      </div>
      {full && (
        <p role="alert" className="px-1 text-xs text-amber-700 dark:text-amber-400">
          {t('listTools.multi.limit', { max: f.number(max) })}
        </p>
      )}
      {more}
    </div>
  )
}
