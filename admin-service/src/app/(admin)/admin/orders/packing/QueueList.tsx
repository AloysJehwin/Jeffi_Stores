'use client'

import { Package, ListChecks, ClipboardList } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { badgeCls } from '@/components/admin/kit/tones'
import type { PickBin, QueueRow } from '@/lib/packing/queue'
import { ageLabel } from './packing-api'

interface Props {
  queue: QueueRow[]
  activeOrderId: string | null
  onOpen: (orderId: string) => void
  pick: boolean
  onTogglePick: () => void
  bins: PickBin[]
  highlightBin: string | null
  onBin: (bin: string | null) => void
}

export default function QueueList({ queue, activeOrderId, onOpen, pick, onTogglePick, bins, highlightBin, onBin }: Props) {
  const t = useTranslations('admin.packing')
  return (
    <aside className="flex min-h-0 flex-col rounded-xl border border-border-default bg-surface-elevated">
      <div className="flex items-center justify-between gap-2 border-b border-border-default px-3 py-2">
        <h2 className="text-sm font-semibold text-foreground">
          {pick ? t('pick.title') : t('queue.title')} <span className="ml-1 text-xs font-normal text-foreground-muted">{pick ? bins.length : queue.length}</span>
        </h2>
        <button type="button" onClick={onTogglePick} aria-pressed={pick} className="inline-flex h-control items-center gap-1.5 rounded-lg border border-border-default px-2.5 text-xs font-medium text-foreground hover:bg-surface-secondary">
          {pick ? <ClipboardList className="h-3.5 w-3.5" /> : <ListChecks className="h-3.5 w-3.5" />}
          {pick ? t('queue.title') : t('pick.toggle')}
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {pick ? (
          bins.length === 0 ? (
            <p className="p-4 text-sm text-foreground-muted">{t('pick.empty')}</p>
          ) : (
            bins.map(b => (
              <div key={b.bin || 'none'} className={`border-b border-border-default px-3 py-2 ${highlightBin && highlightBin === b.bin ? 'bg-accent-500/10' : ''}`}>
                <button type="button" onClick={() => onBin(highlightBin === b.bin ? null : b.bin)} className="text-xs font-semibold uppercase tracking-wide text-foreground">
                  {b.bin || t('pick.noBin')}
                </button>
                <ul className="mt-1 space-y-0.5">
                  {b.items.map(i => (
                    <li key={`${i.productId}-${i.variantId}`} className="flex items-baseline justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate text-foreground-secondary">{i.name}</span>
                      <span className="shrink-0 font-medium text-foreground">{i.qty}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )
        ) : queue.length === 0 ? (
          <p className="p-4 text-sm text-foreground-muted">{t('queue.empty')}</p>
        ) : (
          <ul>
            {queue.map(q => (
              <li key={q.id}>
                <button type="button" onClick={() => onOpen(q.id)} className={`flex w-full items-start gap-2.5 border-b border-border-default px-3 py-2.5 text-left hover:bg-surface-secondary ${q.id === activeOrderId ? 'bg-accent-500/10' : ''}`}>
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-400">
                    <Package className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-foreground">{q.orderNumber}</span>
                      <span className="shrink-0 text-xs text-foreground-muted">{ageLabel(q.ageMinutes)}</span>
                    </span>
                    <span className="block truncate text-xs text-foreground-secondary">
                      {q.firstName}
                      {q.city ? ` · ${q.city}` : ''}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-1 text-xs text-foreground-muted">
                      {t('queue.items', { count: q.units })}
                      {q.isCod && <span className={badgeCls('amber')}>{t('badge.cod')}</span>}
                      {q.hasNote && <span className={badgeCls('blue')}>{t('badge.note')}</span>}
                      {q.hasGift && <span className={badgeCls('green')}>{t('badge.gift')}</span>}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  )
}
