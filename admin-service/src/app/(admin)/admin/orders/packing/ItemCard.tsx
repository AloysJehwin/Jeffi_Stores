'use client'

import { useState } from 'react'
import { Check, Minus, AlertTriangle, PackageX } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { badgeCls } from '@/components/admin/kit/tones'
import type { PackEventRow, PackItem, TallyLine } from '@/lib/packing/types'
import Ltr from '@/components/ui/Ltr'

interface Props {
  item: PackItem
  line: TallyLine
  events: PackEventRow[]
  locked: boolean
  highlight: boolean
  scanEachUnit: boolean
  onPack: (qty: number, payload?: Record<string, unknown>) => void
  onUnpack: () => void
  onShort: () => void
  onDamaged: () => void
}

export default function ItemCard({ item, line, events, locked, highlight, scanEachUnit, onPack, onUnpack, onShort, onDamaged }: Props) {
  const t = useTranslations('admin.packing')
  const [serialOpen, setSerialOpen] = useState(false)
  const [serial, setSerial] = useState('')
  const captured = events.filter(e => !e.undoneAt && e.orderItemId === item.id && e.kind === 'pack' && (e.payload?.serial || e.payload?.lot))
  const tone = line.done ? 'border-green-500/60' : line.short || line.damaged ? 'border-amber-500/60' : 'border-border-default'

  function pack() {
    if (item.serialized) return setSerialOpen(true)
    // Scan-each-unit stores count one at a time; otherwise the card packs everything still open.
    onPack(scanEachUnit ? 1 : line.remaining || 1)
  }
  function submitSerial() {
    const s = serial.trim()
    if (!s) return
    onPack(1, { serial: s })
    setSerial('')
    setSerialOpen(line.remaining > 1)
  }

  return (
    <article className={`flex flex-col rounded-xl border-2 bg-surface-elevated p-3 ${tone} ${highlight ? 'ring-2 ring-accent-500' : ''}`}>
      <div className="flex gap-3">
        {item.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.imageUrl} alt="" className="h-16 w-16 shrink-0 rounded-lg bg-surface-secondary object-contain" />
        ) : (
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-foreground-muted">
            <PackageX className="h-6 w-6" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-foreground break-words">{item.name}</h3>
          {item.variantName && <p className="text-xs text-foreground-secondary break-words">{item.variantName}</p>}
          <p className="font-mono text-xs text-foreground-muted"><Ltr>{item.sku}</Ltr></p>
        </div>
        <div className="text-end">
          <p className="text-lg font-semibold text-foreground">
            {line.packed}
            <span className="text-foreground-muted"> / {line.qty}</span>
          </p>
          {line.done && <Check className="ms-auto h-4 w-4 text-green-600" aria-label={t('item.done')} />}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1">
        {item.bins.map(b => (
          <span key={b} className={badgeCls('blue')}>
            {b}
          </span>
        ))}
        {item.serialized && <span className={badgeCls('muted')}>{t('item.serialized')}</span>}
        {item.batchTracked && <span className={badgeCls('muted')}>{t('item.lot')}</span>}
        {line.short > 0 && <span className={badgeCls('amber')}>{t('item.shortN', { count: line.short })}</span>}
        {line.damaged > 0 && <span className={badgeCls('red')}>{t('item.damagedN', { count: line.damaged })}</span>}
      </div>

      {captured.length > 0 && (
        <p className="mt-1 break-all font-mono text-[11px] text-foreground-muted">
          {captured.map(e => e.payload?.serial ?? e.payload?.lot).join(', ')}
        </p>
      )}

      {serialOpen && !locked && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={e => {
            e.preventDefault()
            submitSerial()
          }}
        >
          <input autoFocus value={serial} onChange={e => setSerial(e.target.value)} placeholder={t('item.serialPlaceholder')} aria-label={t('item.serialPlaceholder')} className="h-control min-w-0 flex-1 rounded-lg border border-border-default bg-surface px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500/40" />
          <button type="submit" className="inline-flex h-control items-center rounded-lg bg-accent-500 px-3 text-sm font-medium text-white hover:bg-accent-600">
            {t('item.add')}
          </button>
        </form>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={locked || line.done} onClick={pack} className="inline-flex h-control flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent-500 px-3 text-sm font-medium text-white hover:bg-accent-600 disabled:opacity-50">
          <Check className="h-4 w-4" />
          {t('item.packed')}
        </button>
        <button type="button" disabled={locked || line.packed === 0} onClick={onUnpack} aria-label={t('item.unpack')} title={t('item.unpack')} className="inline-flex h-control aspect-square items-center justify-center rounded-lg border border-border-default text-foreground hover:bg-surface-secondary disabled:opacity-50">
          <Minus className="h-4 w-4" />
        </button>
        <button type="button" disabled={locked || line.done} onClick={onShort} className="inline-flex h-control items-center justify-center rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary disabled:opacity-50">
          {t('item.short')}
        </button>
        <button type="button" disabled={locked || line.done} onClick={onDamaged} className="inline-flex h-control items-center justify-center gap-1 rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary disabled:opacity-50">
          <AlertTriangle className="h-3.5 w-3.5" />
          {t('item.damaged')}
        </button>
      </div>
    </article>
  )
}
