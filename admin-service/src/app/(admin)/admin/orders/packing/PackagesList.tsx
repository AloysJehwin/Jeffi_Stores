'use client'

import { Plus, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { PackItem, PackageRow, Tally } from '@/lib/packing/types'
import { gramsLabel } from './packing-api'

interface Props {
  packages: PackageRow[]
  current: number
  onCurrent: (i: number) => void
  onAdd: () => void
  onRemove: (i: number) => void
  items: PackItem[]
  tally: Tally
  locked: boolean
  onAssign: (pkgIndex: number, itemId: string, qty: number) => void
}

/** Boxes of this order (multi-box) and which packed units go in which one. */
export default function PackagesList({ packages, current, onCurrent, onAdd, onRemove, items, tally, locked, onAssign }: Props) {
  const t = useTranslations('admin.packing')
  const multi = packages.length > 1
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-secondary">{t('packages.title')}</h3>
        <button type="button" disabled={locked || packages.length === 0} onClick={onAdd} className="inline-flex h-control items-center gap-1.5 rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary disabled:opacity-50">
          <Plus className="h-4 w-4" />
          {t('packages.add')}
        </button>
      </div>
      <ul className="mt-2 flex flex-wrap gap-2">
        {packages.map((p, i) => (
          <li key={p.id} className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs ${i === current ? 'border-accent-500 bg-accent-500/10' : 'border-border-default bg-surface'}`}>
            <button type="button" onClick={() => onCurrent(i)} className="font-medium text-foreground">
              {t('packages.box', { n: i + 1 })}
              {p.weightGrams ? ` · ${gramsLabel(p.weightGrams)}` : ''}
              {p.awbNumber ? ` · ${p.awbNumber}` : ''}
            </button>
            {multi && !locked && (
              <button type="button" onClick={() => onRemove(i)} aria-label={t('packages.remove')} className="text-foreground-muted hover:text-foreground">
                <X className="h-3 w-3" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {multi && (
        <div className="mt-2 space-y-1.5">
          <p className="text-xs text-foreground-muted">{t('packages.assignHint')}</p>
          {items.map(it => {
            const packed = tally.lines.find(l => l.itemId === it.id)?.packed ?? 0
            if (!packed) return null
            const qty = packages[current]?.items.find(x => x.orderItemId === it.id)?.qty ?? 0
            return (
              <label key={it.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 truncate text-foreground-secondary">{it.name}</span>
                <input type="number" min={0} max={packed} value={qty} disabled={locked} onChange={e => onAssign(current, it.id, Math.max(0, Math.min(packed, Number(e.target.value) || 0)))} aria-label={t('packages.assignQty', { name: it.name })} className="h-control w-16 rounded-lg border border-border-default bg-surface px-2 text-sm text-foreground" />
              </label>
            )
          })}
        </div>
      )}
    </div>
  )
}
