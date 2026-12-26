'use client'

import { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { kgToGrams } from '@/lib/packing/logic'
import type { PackBox } from '@/lib/packing/types'
import { gramsLabel } from './packing-api'

interface Props {
  boxes: PackBox[]
  suggestedId: string | null
  suggestedReason?: 'own' | 'fit' | null
  selectedId: string | null
  weightGrams: number | null
  expectedGrams: number | null
  locked: boolean
  onBox: (box: PackBox) => void
  onWeight: (grams: number | null) => void
}

const dims = (b: PackBox) => `${b.lengthCm} x ${b.breadthCm} x ${b.heightCm} cm`

/** Box cards (suggested one first) and the weight field: a USB scale that types a number and Enter works. */
export default function BoxPicker({ boxes, suggestedId, suggestedReason, selectedId, weightGrams, expectedGrams, locked, onBox, onWeight }: Props) {
  const t = useTranslations('admin.packing')
  const [unit, setUnit] = useState<'g' | 'kg'>('kg')
  const show = (g: number | null) => (g ? String(unit === 'kg' ? g / 1000 : g) : '')
  const [text, setText] = useState(show(weightGrams))
  useEffect(() => setText(show(weightGrams)), [weightGrams, unit]) // eslint-disable-line react-hooks/exhaustive-deps

  function commit() {
    const n = Number(text.replace(',', '.'))
    const g = Number.isFinite(n) && n > 0 ? (unit === 'kg' ? kgToGrams(n) : Math.round(n)) : null
    if (g !== weightGrams) onWeight(g)
  }
  const ordered = [...boxes].sort((a, b) => (a.id === suggestedId ? -1 : b.id === suggestedId ? 1 : 0))

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-secondary">{t('box.title')}</h3>
        {boxes.length === 0 ? (
          <p className="mt-2 text-xs text-foreground-muted">{t('box.none')}</p>
        ) : (
          <div className="mt-2 grid grid-cols-2 gap-2">
            {ordered.map(b => (
              <button key={b.id} type="button" disabled={locked} onClick={() => onBox(b)} aria-pressed={b.id === selectedId} className={`rounded-lg border-2 p-2 text-start text-sm disabled:opacity-60 ${b.id === selectedId ? 'border-accent-500 bg-accent-500/10' : 'border-border-default bg-surface hover:bg-surface-secondary'}`}>
                <span className="block truncate font-medium text-foreground">{b.name}</span>
                <span className="block text-xs text-foreground-muted">{dims(b)}</span>
                {b.id === suggestedId && (
                  <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-accent-600">
                    <Sparkles className="h-3 w-3" />
                    {suggestedReason === 'own' ? t('box.own') : suggestedReason === 'fit' ? t('box.fit') : t('box.suggested')}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
      <div>
        <label htmlFor="pack-weight" className="text-xs font-semibold uppercase tracking-wide text-foreground-secondary">
          {t('weight.label')}
        </label>
        <div className="mt-1 flex gap-2">
          <input
            id="pack-weight"
            inputMode="decimal"
            value={text}
            disabled={locked}
            onChange={e => setText(e.target.value)}
            onBlur={commit}
            onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), commit())}
            placeholder={unit === 'kg' ? '0.00' : '0'}
            className="h-control min-w-0 flex-1 rounded-lg border border-border-default bg-surface px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500/40 disabled:opacity-60"
          />
          <button type="button" onClick={() => setUnit(unit === 'kg' ? 'g' : 'kg')} aria-label={t('weight.unit')} className="inline-flex h-control w-14 items-center justify-center rounded-lg border border-border-default text-sm font-medium text-foreground hover:bg-surface-secondary">
            {unit}
          </button>
        </div>
        {expectedGrams ? <p className="mt-1 text-xs text-foreground-muted">{t('weight.expected', { weight: gramsLabel(expectedGrams) })}</p> : null}
      </div>
    </div>
  )
}
