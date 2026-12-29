'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { X, Search } from 'lucide-react'
import { MAX_FILTER_VALUES, joinFilterValues, splitFilterValues } from '@jeffi/list-filters/client'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { CheckList } from './kit/check-list'

interface ValueRow {
  value: string
  count: number
}

interface Props {
  field: string
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  multi?: boolean
  endpoint?: string
  /** Column heading for the counts. */
  noun?: string
  /** The list's other filters (a query string); the counts are narrowed to them. */
  context?: string
  /** Phones: the values open in place under the field, as rows to tap, not in a window over the sheet. */
  inline?: boolean
}

const PAGE_SIZE = 50

export default function FilterValueHelp({
  field,
  label,
  value,
  onChange,
  placeholder,
  multi = true,
  endpoint = '/api/admin/products/attribute-values',
  noun,
  context = '',
  inline = false,
}: Props) {
  const t = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const ts = useTranslations('ui.select')
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState<ValueRow[]>([])
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [full, setFull] = useState(false)
  const f = useStoreFormatters()
  const selected = splitFilterValues(value)
  const searchRef = useRef<HTMLInputElement>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const ctxRef = useRef(context)
  ctxRef.current = context

  const fetchValues = useCallback(
    async (q: string, p = 1) => {
      if (p === 1) setLoading(true)
      else setLoadingMore(true)
      try {
        const qs = new URLSearchParams({ field, search: q, page: String(p) })
        if (ctxRef.current) qs.set('context', ctxRef.current)
        const res = await fetch(`${endpoint}?${qs}`, { credentials: 'include' })
        if (res.ok) {
          const data = await res.json()
          const got: ValueRow[] = data.values || []
          setRows(prev => (p === 1 ? got : [...prev, ...got]))
          setHasMore(typeof data.hasMore === 'boolean' ? data.hasMore : got.length >= PAGE_SIZE)
          setPage(p)
        }
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [field, endpoint]
  )

  useEffect(() => {
    if (!open) return
    fetchValues('')
    if (!inline) setTimeout(() => searchRef.current?.focus(), 50)
  }, [open, fetchValues, inline])

  useEffect(() => {
    if (!open) return
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => fetchValues(search), 300)
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [search, open, fetchValues])

  function toggle(v: string) {
    if (!multi) {
      onChange(v === value ? '' : v)
      setOpen(false)
      return
    }
    if (!selected.includes(v) && selected.length >= MAX_FILTER_VALUES) return setFull(true)
    setFull(false)
    const next = selected.includes(v) ? selected.filter(s => s !== v) : [...selected, v]
    onChange(joinFilterValues(next))
  }

  function removeTag(v: string) {
    onChange(joinFilterValues(selected.filter(s => s !== v)))
  }

  return (
    <>
      {/* Input with browse icon */}
      <div className="relative">
        <div
          className={`w-full min-h-control flex items-center flex-wrap gap-1 ps-2 pe-8 py-1 text-sm border rounded-lg bg-surface cursor-text transition-colors
            ${selected.length > 0 ? 'border-accent-400' : 'border-border-secondary hover:border-border-default'}`}
          onClick={() => setOpen(o => !inline || !o)}
        >
          {selected.length === 0 && (
            <span className="text-foreground-muted text-sm px-1">{placeholder || t('filters.values.any', { label })}</span>
          )}
          {selected.map(v => (
            <span
              key={v}
              className="inline-flex max-w-full min-w-0 items-center gap-1 px-1.5 py-0.5 text-xs max-md:min-h-8 [overflow-wrap:anywhere] bg-accent-50 dark:bg-accent-900/20 text-accent-700 dark:text-accent-300 border border-accent-200 dark:border-accent-700 rounded"
            >
              {v}
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation()
                  removeTag(v)
                }}
                aria-label={ts('removeOption', { label: v })}
                className="shrink-0 hover:text-accent-900 max-md:relative max-md:-m-1.5 max-md:p-1.5 max-md:hit-44"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}
        </div>
        {/* Browse icon */}
        <button
          type="button"
          onClick={() => setOpen(o => !inline || !o)}
          aria-expanded={inline ? open : undefined}
          className="hit-44 absolute end-2 top-1/2 -translate-y-1/2 text-foreground-muted hover:text-foreground transition-colors"
          title={t('filters.values.browse', { label })}
          aria-label={t('filters.values.browse', { label })}
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <rect x="8" y="3" width="13" height="13" rx="1" />
            <path d="M3 8h5M3 12h5M3 16h5M3 20h13" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {inline && open && (
        <div className="mt-1.5">
          <CheckList
            label={label}
            multi={multi}
            options={rows.map(r => ({ value: r.value, label: r.value, hint: String(r.count) }))}
            values={selected}
            onChange={next => {
              onChange(joinFilterValues(next))
              if (!multi) setOpen(false)
            }}
            search={{ value: search, onChange: setSearch }}
            busy={loading}
            more={
              hasMore && !loading ? (
                <button type="button" disabled={loadingMore} onClick={() => fetchValues(search, page + 1)} className="control-md w-full border border-border-default text-foreground-secondary disabled:opacity-50">
                  {loadingMore ? t('filters.values.loading') : t('filters.values.loadMore')}
                </button>
              ) : null
            }
          />
        </div>
      )}

      {/* Value Help Popup (portalled: it can open from inside a sheet) */}
      {open && !inline && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[1100] flex items-center justify-center p-4 bg-black/50"
          onClick={() => setOpen(false)}
          onKeyDown={e => {
            if (e.key !== 'Escape') return
            // Closes only this popup, not a dialog or sheet it opened from.
            e.stopPropagation()
            setOpen(false)
          }}
        >
          <div
            className="bg-surface-elevated rounded-xl border border-border-default shadow-2xl w-full max-w-xl max-h-[80vh] max-md:max-h-full flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border-default">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-foreground">{t('filters.values.select', { label })}</h2>
                {multi && selected.length > 0 && (
                  <p className="text-xs text-foreground-muted mt-0.5">{t('filters.selected', { count: selected.length })}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={tc('actions.close')}
                className="shrink-0 text-foreground-muted hover:text-foreground max-md:-m-3 max-md:p-3"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search */}
            <div className="px-5 py-3 border-b border-border-default">
              <div className="relative">
                <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-foreground-muted" />
                <input
                  ref={searchRef}
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder={t('filters.values.search', { label })}
                  className="w-full ps-9 pe-3 h-control text-sm border border-border-secondary rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500 placeholder:text-foreground-muted"
                />
              </div>
            </div>

            {/* Selected chips */}
            {multi && selected.length > 0 && (
              <div className="px-5 py-2 border-b border-border-default flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                {selected.map(v => (
                  <span
                    key={v}
                    className="inline-flex min-w-0 max-w-full items-center gap-1 px-2 py-0.5 text-xs max-md:min-h-8 [overflow-wrap:anywhere] bg-accent-50 dark:bg-accent-900/20 text-accent-700 dark:text-accent-300 border border-accent-200 rounded-full"
                  >
                    {v}
                    <button type="button" onClick={() => removeTag(v)} aria-label={ts('removeOption', { label: v })} className="shrink-0 max-md:relative max-md:-m-1.5 max-md:p-1.5 max-md:hit-44">
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  onClick={() => onChange('')}
                  className="text-xs text-foreground-muted hover:text-foreground underline"
                >
                  {t('filters.clearAll')}
                </button>
              </div>
            )}

            {/* Results table */}
            <div className="flex-1 min-h-0 overflow-y-auto">
              {loading ? (
                <div className="flex items-center justify-center py-12">
                  <div className="w-6 h-6 border-2 border-accent-500 border-t-transparent rounded-full animate-spin" />
                </div>
              ) : rows.length === 0 ? (
                <p className="text-sm text-foreground-muted text-center py-12">{t('filters.values.none')}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-surface-secondary sticky top-0">
                    <tr>
                      {multi && <th className="w-10 px-4 py-2.5" />}
                      <th className="px-4 py-2.5 text-start text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                        {t('filters.values.value')}
                      </th>
                      <th className="px-4 py-2.5 text-end text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                        {noun ?? t('filters.values.products')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-default">
                    {rows.map(r => {
                      const isSelected = selected.includes(r.value)
                      return (
                        <tr
                          key={r.value}
                          className={`max-md:h-11 cursor-pointer transition-colors hover:bg-surface-secondary/60 ${isSelected ? 'bg-accent-50 dark:bg-accent-900/10' : ''}`}
                          onClick={() => toggle(r.value)}
                        >
                          {multi && (
                            <td className="px-4 py-2.5">
                              <span
                                className={`w-4 h-4 rounded border flex items-center justify-center
                                ${isSelected ? 'bg-accent-500 border-accent-500' : 'border-border-secondary'}`}
                              >
                                {isSelected && (
                                  <svg
                                    className="w-2.5 h-2.5 text-white"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                    strokeWidth={3}
                                  >
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                  </svg>
                                )}
                              </span>
                            </td>
                          )}
                          <td
                            className={`px-4 py-2.5 font-medium [overflow-wrap:anywhere] ${isSelected ? 'text-accent-600 dark:text-accent-400' : 'text-foreground'}`}
                          >
                            {r.value}
                          </td>
                          <td className="px-4 py-2.5 text-end text-foreground-muted tabular-nums">{r.count}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
              {!loading && hasMore && (
                <div className="flex justify-center py-3">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => fetchValues(search, page + 1)}
                    className="px-4 h-control-sm max-md:h-control text-xs font-medium text-foreground-secondary border border-border-secondary rounded-lg hover:bg-surface-secondary disabled:opacity-50"
                  >
                    {loadingMore ? t('filters.values.loading') : t('filters.values.loadMore')}
                  </button>
                </div>
              )}
            </div>

            {full && (
              <p role="alert" className="border-t border-border-default px-5 py-2 text-xs text-amber-700 dark:text-amber-400">
                {t('listTools.multi.limit', { max: f.number(MAX_FILTER_VALUES) })}
              </p>
            )}
            {/* Footer */}
            <div className="flex items-center justify-between gap-2 px-5 py-3 border-t border-border-default bg-surface-secondary rounded-b-xl">
              <button
                type="button"
                onClick={() => onChange('')}
                className="px-4 h-control whitespace-nowrap text-sm text-foreground-secondary border border-border-secondary rounded-lg hover:bg-surface transition-colors"
              >
                {tc('actions.clear')}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="px-6 h-control whitespace-nowrap text-sm font-semibold bg-accent-500 hover:bg-accent-600 text-white rounded-lg transition-colors"
              >
                {multi ? t('filters.values.apply', { count: selected.length }) : tc('actions.close')}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  )
}
