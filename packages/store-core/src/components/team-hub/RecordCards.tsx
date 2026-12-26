'use client'

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Lock, X } from 'lucide-react'
import { formatDate } from '@jeffi/i18n'
import { api } from '@/components/admin/kit'
import { Sk } from '@/components/admin/kit/skeleton'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { ap } from '@/lib/shared/admin-path'
import type { RecordCard, RecordRef } from '@/lib/team-hub/types'
import { KIND_META, amountText, recordKey } from './records'

interface Resolver {
  get: (key: string) => RecordCard | undefined
  request: (ref: RecordRef) => void
  subscribe: (key: string, fn: (c: RecordCard) => void) => () => void
}

const Ctx = createContext<Resolver | null>(null)
const BATCH_MS = 30

/** Collects the cards asked for in one 30 ms window and resolves them with a single POST; caches by kind:id. */
export function RecordCardsProvider({ apiBase, enabled = true, children }: { apiBase: string; enabled?: boolean; children: ReactNode }) {
  const cache = useRef(new Map<string, RecordCard>())
  const subs = useRef(new Map<string, Set<(c: RecordCard) => void>>())
  const queue = useRef(new Map<string, RecordRef>())
  const asked = useRef(new Set<string>())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const resolver = useMemo<Resolver | null>(() => {
    if (!enabled) return null
    const publish = (c: RecordCard) => subs.current.get(recordKey(c))?.forEach(fn => fn(c))
    const flush = async () => {
      timer.current = null
      const refs = [...queue.current.values()]
      queue.current.clear()
      for (let i = 0; i < refs.length; i += 50) {
        const chunk = refs.slice(i, i + 50)
        const r = await api<{ cards: RecordCard[] }>(`${apiBase}/records/resolve`, { method: 'POST', json: { refs: chunk } })
        if (r.ok && Array.isArray(r.data.cards)) {
          for (const c of r.data.cards) {
            cache.current.set(recordKey(c), c)
            publish(c)
          }
        } else {
          // Not cached: a remount asks again.
          for (const ref of chunk) {
            asked.current.delete(recordKey(ref))
            publish({ ...ref, access: 'missing' })
          }
        }
      }
    }
    return {
      get: key => cache.current.get(key),
      request: ref => {
        const key = recordKey(ref)
        if (cache.current.has(key) || asked.current.has(key)) return
        asked.current.add(key)
        queue.current.set(key, ref)
        if (!timer.current) timer.current = setTimeout(() => void flush(), BATCH_MS)
      },
      subscribe: (key, fn) => {
        const set = subs.current.get(key) ?? new Set()
        set.add(fn)
        subs.current.set(key, set)
        return () => void set.delete(fn)
      },
    }
  }, [apiBase, enabled])

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )

  return <Ctx.Provider value={resolver}>{children}</Ctx.Provider>
}

/** The viewer's card for a reference; undefined while it loads (or outside a provider). */
export function useRecordCard(ref: RecordRef | null): RecordCard | undefined {
  const ctx = useContext(Ctx)
  const key = ref ? recordKey(ref) : ''
  const [card, setCard] = useState<RecordCard | undefined>(() => (ctx && key ? ctx.get(key) : undefined))
  useEffect(() => {
    if (!ctx || !ref) return
    setCard(ctx.get(key))
    const off = ctx.subscribe(key, setCard)
    ctx.request(ref)
    return off
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx, key])
  return card
}

export const pill = 'inline-flex h-5 items-center rounded-full bg-surface-secondary px-2 text-[10px] font-medium capitalize text-foreground-secondary'
// phone-controls: keep (a record card, taller than 44)
const shell = 'flex min-w-0 items-center gap-2.5 rounded-xl border border-border-default bg-surface px-2.5 py-2 text-start'

/** One shared record. Denied and missing cards carry no data, only a plain sentence. */
export function RecordCardView({ record, className = '' }: { record: RecordRef; className?: string }) {
  const region = useStoreConfig().region
  const card = useRecordCard(record)
  const meta = KIND_META[record.kind] ?? KIND_META.order
  const Icon = meta.icon
  const lower = meta.label.toLowerCase()

  if (!card) {
    return (
      <div className={`${shell} ${className}`} aria-busy="true" aria-label={`Loading ${lower}`}>
        <Sk className="h-9 w-9 shrink-0 rounded-lg" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <Sk className="h-3 w-32" />
          <Sk className="h-2.5 w-20" />
        </div>
      </div>
    )
  }
  if (card.access === 'denied') {
    return (
      <div className={`${shell} text-foreground-muted ${className}`}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-secondary">
          <Lock className="h-4 w-4" aria-hidden />
        </span>
        <p className="text-xs">{`You don't have access to this ${lower}`}</p>
      </div>
    )
  }
  if (card.access === 'missing') {
    return (
      <div className={`${shell} text-foreground-muted ${className}`}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-secondary">
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <p className="text-xs">{`This ${lower} is no longer available`}</p>
      </div>
    )
  }

  const body = (
    <>
      {record.kind === 'product' && card.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={card.image} alt="" className="h-12 w-12 shrink-0 rounded-lg bg-surface-secondary object-cover" />
      ) : (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-300">
          <Icon className="h-[18px] w-[18px]" aria-hidden />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-[10px] font-semibold uppercase tracking-wide text-foreground-muted">{meta.label}</span>
        <span className="block truncate text-sm font-semibold text-foreground">{card.title}</span>
        {card.subtitle && <span className="block truncate text-xs text-foreground-secondary">{card.subtitle}</span>}
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          {card.status && <span className={pill}>{card.status.replace(/_/g, ' ')}</span>}
          {record.kind === 'product' && card.price != null && <span className="text-xs font-medium tabular-nums text-foreground">{`${card.from ? 'From ' : ''}${amountText(card.price, region?.currency)}`}</span>}
          {record.kind === 'product' && card.stock != null && <span className={`text-xs ${card.stock > 0 ? 'text-foreground-muted' : 'text-red-600 dark:text-red-400'}`}>{card.stock > 0 ? `${card.stock} in stock` : 'Out of stock'}</span>}
          {record.kind !== 'product' && card.amount != null && <span className="text-xs font-medium tabular-nums text-foreground">{amountText(card.amount, region?.currency)}</span>}
          {card.date && <span className="text-xs text-foreground-muted">{formatDate(card.date, 'en', { day: 'numeric', month: 'short', year: 'numeric' }, region?.timeZone)}</span>}
        </span>
      </span>
    </>
  )
  return card.href ? (
    <a href={ap(card.href)} className={`${shell} hover:bg-surface-secondary ${className}`}>
      {body}
    </a>
  ) : (
    <div className={`${shell} ${className}`}>{body}</div>
  )
}

/** A small removable chip for a record about to be sent; label from the picked hit, else the resolved card. */
export function RecordChip({ record, label, onRemove }: { record: RecordRef; label?: string; onRemove?: () => void }) {
  const card = useRecordCard(label ? null : record)
  const meta = KIND_META[record.kind]
  const Icon = meta.icon
  const text = label ?? (card?.access === 'ok' ? card.title : meta.label)
  return (
    <span className="inline-flex h-7 max-w-[16rem] shrink-0 items-center gap-1.5 rounded-full border border-border-default bg-surface-secondary ps-2 pe-1 text-xs text-foreground">
      <Icon className="h-3.5 w-3.5 shrink-0 text-violet-500" aria-hidden />
      <span className="truncate">{text}</span>
      {onRemove && (
        <button type="button" aria-label={`Remove ${text}`} onClick={onRemove} className="flex h-5 w-5 max-md:relative max-md:hit-44 shrink-0 items-center justify-center rounded-full text-foreground-muted hover:bg-surface">
          <X className="h-3 w-3" aria-hidden />
        </button>
      )}
    </span>
  )
}
