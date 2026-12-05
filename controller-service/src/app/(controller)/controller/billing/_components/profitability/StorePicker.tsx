'use client'

import { useEffect, useId, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ChevronDown, Search, Store } from 'lucide-react'
import type { StoreOption } from '@controller/lib/overviews/profitability'
import { profitHref } from './palette'

/** The store this page is about, at the right of the tab line: the field with an attached dropdown, "All stores" first,
 *  then stores as you type. */
// i18n-keys: controller.console.profitability.storeStatus.*
export default function StorePicker({ stores, selected }: { stores: StoreOption[]; selected: StoreOption | null }) {
  const t = useTranslations('controller.console')
  const router = useRouter()
  const sp = useSearchParams()
  const [pending, start] = useTransition()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()
  const box = useRef<HTMLDivElement>(null)

  const all = useMemo(() => ({ id: '', name: t('billing.allStores'), slug: t('profitability.picker.wholePlatform'), status: '' }), [t])
  const items = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const hit = needle ? stores.filter(s => s.name.toLowerCase().includes(needle) || s.slug.toLowerCase().includes(needle)) : stores
    return [all, ...hit].slice(0, 50)
  }, [q, stores, all])

  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])

  const choose = (s: { id: string }) => {
    setOpen(false)
    setQ('')
    const href = profitHref({ from: sp.get('from') ?? undefined, to: sp.get('to') ?? undefined }, s.id || null)
    start(() => router.push(href, { scroll: false }))
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive(a => Math.min(a + 1, items.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive(a => Math.max(a - 1, 0))
    } else if (e.key === 'Enter' && open && items[active]) {
      e.preventDefault()
      choose(items[active])
    } else if (e.key === 'Escape') setOpen(false)
  }

  return (
    <div className="flex items-center">
      <div ref={box} className="relative w-44 sm:w-72">
        <div className="flex h-control items-center gap-2 rounded-lg border border-border-default bg-surface-elevated px-2.5 focus-within:ring-2 focus-within:ring-accent-500">
          {open ? <Search className="h-4 w-4 shrink-0 text-foreground-muted" aria-hidden /> : <Store className="h-4 w-4 shrink-0 text-foreground-muted" aria-hidden />}
          <input
            role="combobox"
            aria-label={t('profitability.picker.store')}
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && items[active] ? `${listId}-${active}` : undefined}
            value={open ? q : selected?.name ?? all.name}
            placeholder={t('profitability.picker.search')}
            onFocus={() => {
              setOpen(true)
              setActive(0)
            }}
            onChange={e => {
              setQ(e.target.value)
              setActive(0)
              setOpen(true)
            }}
            onKeyDown={onKey}
            className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-foreground-muted"
          />
          {pending ? <span className="text-[11px] text-foreground-muted">{t('profitability.picker.loading')}</span> : <ChevronDown className="h-4 w-4 shrink-0 text-foreground-muted" aria-hidden />}
        </div>
        {open && (
          <ul id={listId} role="listbox" aria-label={t('profitability.picker.stores')} className="absolute right-0 z-30 mt-1 max-h-80 w-72 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-border-default bg-surface-elevated py-1 shadow-lg">
            {items.length === 1 && q.trim() && <li className="px-3 py-2 text-xs text-foreground-muted">{t('profitability.picker.noMatch', { query: q.trim() })}</li>}
            {items.map((s, i) => (
              <li
                key={s.id || 'all'}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={(selected?.id ?? '') === s.id}
                onMouseDown={e => {
                  e.preventDefault()
                  choose(s)
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm ${i === active ? 'bg-surface-secondary' : ''}`}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium text-foreground" title={s.name}>{s.name}</span>
                  <span className="block truncate text-[11px] text-foreground-muted" title={s.slug}>{s.slug}</span>
                </span>
                {s.status && s.status !== 'active' && (
                  <span className="shrink-0 text-[11px] capitalize text-foreground-muted">{t.has(`profitability.storeStatus.${s.status}`) ? t(`profitability.storeStatus.${s.status}`) : s.status}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
