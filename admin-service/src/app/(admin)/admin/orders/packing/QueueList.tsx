'use client'

import { useMemo, useState } from 'react'
import { ListChecks, ClipboardList } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { PAYMENT_STATUS, StatusBadge, fieldInputCls } from '@/components/admin/kit'
import { Sk } from '@/components/admin/kit/skeleton'
import { badgeCls } from '@/components/admin/kit/tones'
import type { PickBin, QueueRow } from '@/lib/packing/queue'
import { ageLabel } from './packing-api'
import Ltr from '@/components/ui/Ltr'

interface Props {
  queue: QueueRow[]
  activeOrderId: string | null
  onOpen: (orderId: string) => void
  pick: boolean
  onTogglePick: () => void
  bins: PickBin[]
  highlightBin: string | null
  onBin: (bin: string | null) => void
  /** First load in flight: skeleton rows instead of the list or its empty state. */
  loading?: boolean
}

const has = (needle: string, ...vals: (string | null | undefined)[]) => vals.some(v => (v || '').toLowerCase().includes(needle))

export default function QueueList({ queue, activeOrderId, onOpen, pick, onTogglePick, bins, highlightBin, onBin, loading = false }: Props) {
  const t = useTranslations('admin.packing')
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const rows = useMemo(() => (needle ? queue.filter(q => has(needle, q.orderNumber, q.firstName, q.city)) : queue), [queue, needle])
  const shownBins = useMemo(() => (needle ? bins.filter(b => has(needle, b.bin) || b.items.some(i => has(needle, i.name))) : bins), [bins, needle])
  const filterLabel = pick ? t('pick.filter') : t('queue.filter')

  return (
    <aside className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-border-default bg-surface-elevated">
      <div className="space-y-2 border-b border-border-default p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">
            {pick ? t('pick.title') : t('queue.title')} <span className="ms-1 text-xs font-normal tabular-nums text-foreground-muted">{pick ? bins.length : queue.length}</span>
          </h2>
          <button type="button" onClick={onTogglePick} aria-pressed={pick} className="inline-flex h-control items-center gap-1.5 rounded-lg border border-border-default px-2.5 text-xs font-medium text-foreground hover:bg-surface-secondary">
            {pick ? <ClipboardList className="h-3.5 w-3.5" /> : <ListChecks className="h-3.5 w-3.5" />}
            {pick ? t('queue.title') : t('pick.toggle')}
          </button>
        </div>
        <input className={fieldInputCls} value={query} onChange={e => setQuery(e.target.value)} placeholder={filterLabel} aria-label={filterLabel} />
      </div>
      <div className="admin-pane max-h-96 overflow-y-auto lg:max-h-none lg:flex-1">
        {loading ? (
          <ul aria-busy="true" aria-label={t('queue.title')}>
            {Array.from({ length: 6 }).map((_, i) => (
              <li key={i} className="space-y-1.5 border-b border-s-2 border-b-border-default border-s-transparent px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <Sk className="h-3.5 w-24" />
                  <Sk className="h-3 w-10" />
                </div>
                <Sk className={`h-3 ${i % 2 ? 'w-1/3' : 'w-1/2'}`} />
                <Sk className="h-3 w-16" />
              </li>
            ))}
          </ul>
        ) : pick ? (
          shownBins.length === 0 ? (
            <p className="p-4 text-sm text-foreground-muted">{bins.length ? t('queue.noMatch') : t('pick.empty')}</p>
          ) : (
            shownBins.map(b => (
              <div key={b.bin || 'none'} className={`border-b border-s-2 border-b-border-default px-4 py-3 ${highlightBin && highlightBin === b.bin ? 'border-s-accent-500 bg-surface-secondary' : 'border-s-transparent'}`}>
                <button type="button" onClick={() => onBin(highlightBin === b.bin ? null : b.bin)} className="text-xs font-semibold uppercase tracking-wide text-foreground">
                  {b.bin || t('pick.noBin')}
                </button>
                <ul className="mt-1 space-y-0.5">
                  {b.items.map(i => (
                    <li key={`${i.productId}-${i.variantId}`} className="flex items-baseline justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate text-foreground-secondary">{i.name}</span>
                      <span className="shrink-0 font-medium tabular-nums text-foreground">{i.qty}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )
        ) : rows.length === 0 ? (
          <p className="p-4 text-sm text-foreground-muted">{queue.length ? t('queue.noMatch') : t('queue.empty')}</p>
        ) : (
          <ul>
            {rows.map(q => {
              const active = q.id === activeOrderId
              return (
                <li key={q.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(q.id)}
                    aria-current={active || undefined}
                    className={`w-full border-b border-s-2 border-b-border-default px-4 py-3 text-start transition-colors ${active ? 'border-s-accent-500 bg-surface-secondary' : 'border-s-transparent hover:bg-surface-secondary/60'}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-sm font-medium text-foreground" title={q.orderNumber}><Ltr>{q.orderNumber}</Ltr></span>
                      <span className="shrink-0 text-xs tabular-nums text-foreground-muted">{ageLabel(q.ageMinutes)}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-foreground-secondary">
                      {q.firstName}
                      {q.city ? ` · ${q.city}` : ''}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-1 text-xs text-foreground-muted">
                      {t('queue.items', { count: q.units })}
                      {q.draft && <span className={badgeCls('blue')}>{t('badge.draft')}</span>}
                      {q.isCod && <span className={badgeCls('amber')}>{t('badge.cod')}</span>}
                      {q.unpaid && <StatusBadge status="unpaid" map={PAYMENT_STATUS} />}
                      {q.hasNote && <span className={badgeCls('blue')}>{t('badge.note')}</span>}
                      {q.hasGift && <span className={badgeCls('green')}>{t('badge.gift')}</span>}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </aside>
  )
}
