'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Clock, Search, X } from 'lucide-react'
import Popover from '@/components/ui/Popover'
import type { BankTxnRow } from '@/lib/finance/bank-reconciliation/types'
import { amountCls, amountOf, clearHistory, isCredit, pushHistory, readHistory, rupees } from './bank-ui'

type Item = { kind: 'match' | 'recent'; text: string; row?: BankTxnRow }

/** Search in the field with a dropdown under it: matching lines first (from the server), then recent searches. */
export function BankSearch({ value, onChange, accountId }: { value: string; onChange: (q: string) => void; accountId: string | null }) {
  const t = useTranslations('admin.commerce.financial.bank')
  const listId = useId()
  const box = useRef<HTMLDivElement>(null)
  const [q, setQ] = useState(value)
  const [open, setOpen] = useState(false)
  const [history, setHistory] = useState<string[]>([])
  const [preds, setPreds] = useState<BankTxnRow[]>([])
  const [active, setActive] = useState(-1)

  useEffect(() => setQ(value), [value])

  useEffect(() => {
    const s = q.trim()
    if (!open || s.length < 2 || s === value) return setPreds([])
    const ctl = new AbortController()
    const timer = setTimeout(() => {
      const qs = new URLSearchParams({ q: s, pageSize: '6' })
      if (accountId) qs.set('accountId', accountId)
      fetch(`/api/admin/financial/bank/transactions?${qs}`, { signal: ctl.signal, credentials: 'include' })
        .then(r => (r.ok ? r.json() : null))
        .then(j => setPreds(Array.isArray(j?.rows) ? j.rows : []))
        .catch(() => {})
    }, 250)
    return () => {
      clearTimeout(timer)
      ctl.abort()
    }
  }, [q, open, value, accountId])

  const needle = q.trim().toLowerCase()
  const items: Item[] = []
  for (const r of preds) {
    const text = r.counterparty || r.utr || r.description.slice(0, 60)
    if (!items.some(i => i.text.toLowerCase() === text.toLowerCase())) items.push({ kind: 'match', text, row: r })
  }
  for (const h of history.filter(x => !needle || x.toLowerCase().includes(needle)).slice(0, needle ? 3 : 8)) {
    if (!items.some(i => i.text.toLowerCase() === h.toLowerCase())) items.push({ kind: 'recent', text: h })
  }
  const firstRecent = items.findIndex(i => i.kind === 'recent')

  function commit(text: string) {
    const v = text.trim()
    setQ(v)
    setOpen(false)
    setActive(-1)
    if (v) setHistory(pushHistory(v))
    onChange(v)
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setOpen(true)
      if (!items.length) return
      setActive(a => (e.key === 'ArrowDown' ? (a + 1) % items.length : (a - 1 + items.length) % items.length))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      commit(active >= 0 && items[active] ? items[active].text : q)
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div ref={box} className="relative min-w-[12rem] flex-1">
      <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
      <input
        role="combobox"
        aria-expanded={open && items.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label={t('filters.search')}
        value={q}
        placeholder={t('filters.search')}
        onChange={e => {
          setQ(e.target.value)
          setOpen(true)
          setActive(-1)
        }}
        onFocus={() => {
          setHistory(readHistory())
          setOpen(true)
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKey}
        className="field-md w-full border border-border-default bg-surface-elevated ps-9 pe-9 max-md:pe-11 text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500/40"
      />
      {q && (
        <button type="button" onClick={() => commit('')} aria-label={t('filters.clearSearch')} title={t('filters.clearSearch')} className="absolute end-2 max-md:end-0 top-1/2 inline-flex h-6 max-md:h-control w-6 max-md:w-control -translate-y-1/2 items-center justify-center rounded text-foreground-muted hover:bg-surface-secondary">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
      <Popover
        open={open && items.length > 0}
        anchor={box}
        placement="bottom-start"
        sameWidth
        fit
        onDismiss={() => setOpen(false)}
        className="overflow-hidden rounded-lg border border-border-default bg-surface-elevated shadow-xl"
      >
        <div id={listId} role="listbox" className="max-h-[320px] overflow-y-auto overscroll-contain py-1">
          {items.map((it, i) => (
            <div key={`${it.kind}:${it.text}`}>
              {(i === 0 && it.kind === 'match') || i === firstRecent ? (
                <div className="flex items-center justify-between px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-foreground-muted">
                  <span>{it.kind === 'match' ? t('filters.matches') : t('filters.recent')}</span>
                  {it.kind === 'recent' && (
                    <button
                      type="button"
                      onMouseDown={e => e.preventDefault()}
                      onClick={() => {
                        clearHistory()
                        setHistory([])
                      }}
                      className="normal-case tracking-normal text-accent-600 hover:underline"
                    >
                      {t('filters.clearHistory')}
                    </button>
                  )}
                </div>
              ) : null}
              <button
                type="button"
                role="option"
                aria-selected={i === active}
                onMouseDown={e => e.preventDefault()}
                onClick={() => commit(it.text)}
                className={`flex w-full items-center gap-2 px-3 py-2 max-md:min-h-control text-start text-sm ${i === active ? 'bg-surface-secondary' : 'hover:bg-surface-secondary'}`}
              >
                {it.kind === 'recent' ? <Clock aria-hidden className="h-3.5 w-3.5 shrink-0 text-foreground-muted" /> : <Search aria-hidden className="h-3.5 w-3.5 shrink-0 text-foreground-muted" />}
                <span className="min-w-0 flex-1 truncate text-foreground">{it.text}</span>
                {it.row && <span className={`shrink-0 text-xs tabular-nums ${amountCls(isCredit(it.row))}`}>{rupees(amountOf(it.row))}</span>}
              </button>
            </div>
          ))}
        </div>
      </Popover>
    </div>
  )
}
