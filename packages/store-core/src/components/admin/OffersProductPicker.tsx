'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { fieldInputCls } from '@/components/admin/kit'
import Popover from '@/components/ui/Popover'
import { Sk } from '@/components/admin/kit/skeleton'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import AdminSelect, { type SelectOption } from '@/components/admin/AdminSelect'

interface PickedProduct {
  id: string
  name: string
  sku: string | null
}

interface SuggestItem {
  id: string
  label: string
  sublabel?: string
}

export interface AssignOption extends SelectOption {
  name: string
  count: number
}

type BulkKind = 'category' | 'brand'
type BulkAction = 'add' | 'remove'

const FILTER_THRESHOLD = 12

export default function OfferProductPicker({
  offerId,
  draftId,
  canWrite,
  categoryOptions,
  brandOptions,
}: {
  offerId: string
  /** Read and write this draft's product list; without one, the live membership. */
  draftId?: string | null
  canWrite: boolean
  categoryOptions: AssignOption[]
  brandOptions: AssignOption[]
}) {
  const { showToast, showConfirm } = useToast()
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const [members, setMembers] = useState<PickedProduct[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SuggestItem[]>([])
  const [searching, setSearching] = useState(false)
  const [filter, setFilter] = useState('')
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null)
  const searchBox = useRef<HTMLDivElement>(null)
  const busy = loading || saving || bulkBusy
  const productsUrl = `/api/admin/product-offers/${offerId}/products${draftId ? `?draft=${draftId}` : ''}`

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      const res = await fetch(productsUrl, { credentials: 'include' })
      if (!res.ok) throw new Error('failed')
      const d = await res.json()
      setMembers(d.products || [])
    } catch {
      if (!quiet) showToast(t('offersPicker.loadFailed'), 'error')
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [productsUrl, showToast, t])

  useEffect(() => {
    load()
  }, [load])
  useLiveRefresh(() => {
    if (!saving && !bulkBusy) void load(true)
  })

  useEffect(() => {
    const q = query.trim()
    if (debounce.current) clearTimeout(debounce.current)
    if (q.length < 2) {
      setResults([])
      return
    }
    debounce.current = setTimeout(async () => {
      setSearching(true)
      try {
        const res = await fetch(`/api/admin/product-offers/${offerId}/products?q=${encodeURIComponent(q)}`, {
          credentials: 'include',
        })
        const d = await res.json().catch(() => ({}))
        setResults(Array.isArray(d.items) ? d.items : [])
      } catch {
        setResults([])
      } finally {
        setSearching(false)
      }
    }, 250)
    return () => {
      if (debounce.current) clearTimeout(debounce.current)
    }
  }, [query, offerId])

  async function persist(next: PickedProduct[]) {
    setSaving(true)
    try {
      const res = await fetch(productsUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ productIds: next.map(p => p.id) }),
      })
      if (!res.ok) {
        showToast(t('offersPicker.saveFailed'), 'error')
        await load(true)
      }
    } catch {
      showToast(t('offersPicker.saveFailed'), 'error')
      await load(true)
    } finally {
      setSaving(false)
    }
  }

  function add(item: SuggestItem) {
    if (members.some(m => m.id === item.id)) return
    const next = [...members, { id: item.id, name: item.label, sku: item.sublabel ?? null }]
    setMembers(next)
    setQuery('')
    setResults([])
    persist(next)
  }

  function remove(id: string) {
    const next = members.filter(m => m.id !== id)
    setMembers(next)
    persist(next)
  }

  async function runBulk(kind: BulkKind, action: BulkAction, option: AssignOption) {
    if (action === 'remove') {
      const ok = await showConfirm({
        title: t('offersPicker.removeTitle'),
        message: t('offersPicker.removeMessage', { name: option.name }),
        confirmText: tc('actions.remove'),
        cancelText: tc('actions.cancel'),
        type: 'danger',
      })
      if (!ok) return
    }
    setBulkBusy(true)
    try {
      const res = await fetch(productsUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action, [kind === 'category' ? 'categoryId' : 'brandId']: option.value }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(d.error || t('offersPicker.updateFailed'), 'error')
        return
      }
      const n: number = d.changed ?? 0
      const message =
        action === 'add'
          ? n
            ? t('offersPicker.added', { count: n, name: option.name })
            : t('offersPicker.allAlready', { name: option.name })
          : n
            ? t('offersPicker.removed', { count: n, name: option.name })
            : t('offersPicker.noneFrom', { name: option.name })
      showToast(message, 'success')
      await load(true)
    } catch {
      showToast(t('offersPicker.updateFailed'), 'error')
    } finally {
      setBulkBusy(false)
    }
  }

  const f = filter.trim().toLowerCase()
  const visible = f
    ? members.filter(m => m.name.toLowerCase().includes(f) || (m.sku ?? '').toLowerCase().includes(f))
    : members

  return (
    <div className="space-y-5 max-md:space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('offersPicker.title')}</h2>
        {loading && !members.length ? (
          <Sk className="h-3 w-20" />
        ) : (
          <span className="text-xs text-foreground-muted">
            {saving || bulkBusy
              ? t('offersPicker.assignedSaving', { count: members.length })
              : t('offersPicker.assigned', { count: members.length })}
          </span>
        )}
      </div>

      <RequireWrite scope="coupons:write">
        <div className="space-y-4">
          <div>
            <p className="text-xs font-medium text-foreground-secondary mb-1.5">{t('offersPicker.addSingle')}</p>
            <div ref={searchBox} className="relative">
              <input
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder={t('offersPicker.searchPlaceholder')}
                disabled={!canWrite || busy}
                className={fieldInputCls}
              />
              <Popover open={(results.length > 0 || searching) && query.trim().length >= 2} anchor={searchBox} placement="bottom-start" sameWidth className="max-h-60 overflow-auto rounded-lg border border-border-default bg-surface-elevated shadow-lg">
                  {searching && <p className="px-3 py-2 text-xs text-foreground-muted">{t('offersPicker.searching')}</p>}
                  {results.map(item => {
                    const already = members.some(m => m.id === item.id)
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => add(item)}
                        disabled={already}
                        className="w-full text-start px-3 py-2 max-md:min-h-11 text-sm hover:bg-surface-secondary disabled:opacity-40 flex items-center justify-between gap-2"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-foreground" title={item.label}>{item.label}</span>
                          {item.sublabel && (
                            <span className="block truncate text-[11px] text-foreground-muted" title={item.sublabel}>{item.sublabel}</span>
                          )}
                        </span>
                        {already && <span className="text-[10px] text-foreground-muted shrink-0">{t('offersPicker.alreadyAdded')}</span>}
                      </button>
                    )
                  })}
                  {!searching && results.length === 0 && (
                    <p className="px-3 py-2 text-xs text-foreground-muted">{t('offersPicker.noMatches')}</p>
                  )}
              </Popover>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <BulkAssign
              label={t('offersPicker.byCategory')}
              placeholder={t('offersPicker.chooseCategory')}
              hint={t('offersPicker.categoryHint')}
              options={categoryOptions}
              disabled={!canWrite || busy}
              onRun={(action, option) => runBulk('category', action, option)}
            />
            <BulkAssign
              label={t('offersPicker.byBrand')}
              placeholder={t('offersPicker.chooseBrand')}
              hint={t('offersPicker.brandHint')}
              options={brandOptions}
              disabled={!canWrite || busy}
              onRun={(action, option) => runBulk('brand', action, option)}
            />
          </div>
        </div>
      </RequireWrite>

      <div className="space-y-2 border-t border-border-default pt-4">
        {members.length > FILTER_THRESHOLD && (
          <input
            type="text"
            value={filter}
            onChange={e => setFilter(e.target.value)}
            placeholder={t('offersPicker.filterPlaceholder', { count: members.length })}
            className="w-full sm:max-w-sm px-3 h-control-sm rounded-lg border border-border-default bg-surface text-sm focus:outline-none focus:ring-2 focus:ring-accent-400"
          />
        )}
        <div className="flex flex-wrap gap-2 max-h-[32rem] overflow-y-auto">
          {loading &&
            !members.length &&
            ['w-28', 'w-36', 'w-24', 'w-32', 'w-40', 'w-28', 'w-20', 'w-36'].map((w, i) => <Sk key={i} className={`h-6 rounded-full ${w}`} />)}
          {!loading && members.length === 0 && (
            <p className="text-xs text-foreground-muted">{t('offersPicker.empty')}</p>
          )}
          {!loading && members.length > 0 && visible.length === 0 && (
            <p className="min-w-0 text-xs text-foreground-muted [overflow-wrap:anywhere]">{t('offersPicker.noFilterMatch', { query: filter.trim() })}</p>
          )}
          {visible.map(m => (
            <span
              key={m.id}
              className="inline-flex min-w-0 max-w-full items-center gap-1.5 ps-2.5 pe-1 py-1 rounded-full bg-surface-secondary border border-border-default text-xs text-foreground"
            >
              <span className="min-w-0 max-w-[16rem] truncate" title={m.sku ? `${m.name} · ${m.sku}` : m.name}>
                {m.name}
                {m.sku ? ` · ${m.sku}` : ''}
              </span>
              {canWrite && (
                <button
                  type="button"
                  onClick={() => remove(m.id)}
                  title={tc('actions.remove')}
                  aria-label={tc('actions.remove')}
                  disabled={busy}
                  className="w-4 h-4 shrink-0 rounded-full flex items-center justify-center text-foreground-muted hover:text-red-500 hover:bg-red-500/10 disabled:opacity-40"
                >
                  <svg viewBox="0 0 16 16" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2}>
                    <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
                  </svg>
                </button>
              )}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

function BulkAssign({
  label,
  placeholder,
  hint,
  options,
  disabled,
  onRun,
}: {
  label: string
  placeholder: string
  hint: string
  options: AssignOption[]
  disabled: boolean
  onRun: (action: BulkAction, option: AssignOption) => void
}) {
  const t = useTranslations('admin.commerce')
  const [value, setValue] = useState('')
  const selected = options.find(o => o.value === value) ?? null
  const inactive = disabled || !selected

  return (
    <div className="rounded-lg border border-border-default bg-surface-secondary/40 p-3 space-y-2">
      <p className="mb-1.5 text-xs font-medium text-foreground-secondary">{label}</p>
      <AdminSelect
        ariaLabel={label}
        value={value}
        options={options}
        placeholder={options.length ? placeholder : t('offersPicker.nothingAvailable')}
        disabled={disabled || options.length === 0}
        onChange={setValue}
        sm
      />
      <p className="text-[11px] text-foreground-muted">{hint}</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={inactive}
          onClick={() => selected && onRun('add', selected)}
          className="px-3 h-control-sm rounded-lg bg-accent-600 hover:bg-accent-700 text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {selected ? t('offersPicker.addCount', { count: selected.count }) : t('offersPicker.addAll')}
        </button>
        <button
          type="button"
          disabled={inactive}
          onClick={() => selected && onRun('remove', selected)}
          className="px-3 h-control-sm rounded-lg border border-border-default text-xs font-medium text-foreground-secondary hover:text-red-600 hover:border-red-300 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {t('offersPicker.removeFromOffer')}
        </button>
      </div>
    </div>
  )
}
