'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Search } from 'lucide-react'
import type { TenantOption } from '@controller/lib/owner-support/types'

// i18n-keys: controller.console.support.search.status.*
const statusKey = (s: string) => `support.search.status.${s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())}`

/** Inline store search: the field with an attached dropdown (recent stores on focus, then matches as you type). */
export default function TenantSearch({ onPick, placeholder, autoFocus }: { onPick: (t: TenantOption) => void; placeholder?: string; autoFocus?: boolean }) {
  const t = useTranslations('controller.console')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<TenantOption[]>([])
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    let dead = false
    const timer = setTimeout(async () => {
      setLoading(true)
      const r = await fetch(`/api/admin/ecom/support/tenants?q=${encodeURIComponent(q.trim())}`).catch(() => null)
      const d = r?.ok ? await r.json().catch(() => null) : null
      if (dead) return
      setItems(d?.tenants ?? [])
      setActive(0)
      setLoading(false)
    }, q ? 300 : 0)
    return () => {
      dead = true
      clearTimeout(timer)
    }
  }, [q, open])

  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])

  const choose = (store: TenantOption) => {
    setOpen(false)
    setQ('')
    onPick(store)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive(a => Math.min(a + 1, Math.max(items.length - 1, 0)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive(a => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      if (open && items[active]) {
        e.preventDefault()
        choose(items[active])
      }
    } else if (e.key === 'Escape') setOpen(false)
  }

  return (
    <div ref={box} className="relative">
      <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-foreground-muted pointer-events-none" />
      <input
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={t('support.search.label')}
        autoFocus={autoFocus}
        value={q}
        onChange={e => {
          setQ(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKey}
        placeholder={placeholder ?? t('support.search.placeholder')}
        className="w-full h-9 pl-8 pr-3 rounded-lg border border-border-default bg-surface text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500/40"
      />
      {open && (
        <ul id={listId} role="listbox" className="absolute z-20 left-0 right-0 mt-1 max-h-72 overflow-y-auto rounded-lg border border-border-default bg-surface-elevated shadow-lg">
          {loading && items.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">{t('support.search.searching')}</li>}
          {!loading && items.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">{t('support.search.none')}</li>}
          {items.map((store, i) => (
            <li key={store.id} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(store)}
                className={`w-full text-left px-3 py-2 ${i === active ? 'bg-surface-secondary' : ''}`}
              >
                <span className="flex items-center gap-2">
                  <span title={store.name} className="truncate text-sm font-medium text-foreground">{store.name}</span>
                  <span title={store.slug} className="min-w-0 truncate text-[11px] text-foreground-muted">{store.slug}</span>
                  <span className="ml-auto shrink-0 rounded bg-surface-secondary px-1.5 py-0.5 text-[10px] text-foreground-muted">{t.has(statusKey(store.status)) ? t(statusKey(store.status)) : store.status}</span>
                </span>
                {store.ownerEmail && <span title={store.ownerEmail} className="block truncate text-xs text-foreground-muted">{store.ownerEmail}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
