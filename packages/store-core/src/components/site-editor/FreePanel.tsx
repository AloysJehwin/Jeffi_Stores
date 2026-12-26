'use client'

import { useState } from 'react'
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical, ArrowDownToLine, ArrowUpToLine, ChevronDown, ChevronUp, RotateCcw, Undo2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { Breakpoint } from '@jeffi/site-blocks/design'
import type { AlignKind } from '@/lib/site/code/arrange'
import type { FreeLayer, FreeRect } from '@/lib/site/code/free'

// A free layer's place in its frame at the breakpoint being edited, in %: typed, or dragged on the canvas. Below the
// breakpoint it is placed at, it sits in the flow at its place in the page unless placed there too.
// i18n-keys: ui.siteEditor.align.*
// i18n-keys: ui.siteEditor.free.fields.*
// i18n-keys: ui.siteEditor.breakpoints.*

export interface FreePanelProps {
  layer: FreeLayer
  bp: Breakpoint
  canWrite: boolean
  onRect: (rect: FreeRect) => void
  onRestack: (dir: 'front' | 'back' | 'forward' | 'backward') => void
  onFlow: () => void
  /** Turns it to whole degrees (-180..180); 0 resets. */
  onRotate?: (deg: number) => void
  /** Lines it up with its frame. */
  onAlign?: (kind: AlignKind) => void
}

export const ALIGNS: { kind: AlignKind; label: string; Icon: typeof AlignStartVertical }[] = [
  { kind: 'left', label: 'Align left', Icon: AlignStartVertical },
  { kind: 'center', label: 'Align centre', Icon: AlignCenterVertical },
  { kind: 'right', label: 'Align right', Icon: AlignEndVertical },
  { kind: 'top', label: 'Align top', Icon: AlignStartHorizontal },
  { kind: 'middle', label: 'Align middle', Icon: AlignCenterHorizontal },
  { kind: 'bottom', label: 'Align bottom', Icon: AlignEndHorizontal },
]

const FIELDS: (keyof FreeRect)[] = ['left', 'top', 'width', 'height']

export default function FreePanel({ layer, bp, canWrite, onRect, onRestack, onFlow, onRotate, onAlign }: FreePanelProps) {
  const t = useTranslations('ui.siteEditor')
  const screen = (b: Breakpoint) => t(`breakpoints.${b}`)
  const btn = 'inline-flex items-center gap-1 rounded-md border border-border-default px-2 h-7 max-md:h-control text-xs text-foreground-secondary hover:text-foreground disabled:opacity-40'
  const inherited = layer.from !== bp
  return (
    <section className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('freePlacement.title')}</p>
      <p className="text-[11px] text-foreground-muted">
        {inherited ? t('free.inherited', { from: screen(layer.from), screen: screen(bp) }) : t('free.placed', { screen: screen(bp) })} {t('free.help')}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {FIELDS.map(k => (
          <PctField key={`${k}:${layer.rect[k] ?? ''}`} label={t(`free.fields.${k}`)} optional={k === 'height'} value={layer.rect[k]} disabled={!canWrite} onCommit={v => onRect({ ...layer.rect, [k]: v })} />
        ))}
      </div>
      {onRotate && (
        <div className="flex items-center gap-1.5">
          <RotateField key={layer.rotate ?? 0} value={layer.rotate ?? 0} disabled={!canWrite} onCommit={onRotate} />
          {canWrite && (layer.rotate ?? 0) !== 0 && (
            <button type="button" className={btn} onClick={() => onRotate(0)} aria-label={t('free.resetRotation')}>
              <RotateCcw className="h-3.5 w-3.5" /> {t('free.reset')}
            </button>
          )}
        </div>
      )}
      {canWrite && onAlign && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('free.alignFrame')}>
          {ALIGNS.map(a => (
            <button key={a.kind} type="button" className={btn} onClick={() => onAlign(a.kind)} aria-label={t('free.toFrame', { align: t(`align.${a.kind}`) })} title={t(`align.${a.kind}`)}>
              <a.Icon className="h-3.5 w-3.5" />
            </button>
          ))}
        </div>
      )}
      {canWrite && (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={btn} onClick={() => onRestack('front')} aria-label={t('free.bringFront')}>
            <ArrowUpToLine className="h-3.5 w-3.5" /> {t('free.front')}
          </button>
          <button type="button" className={btn} onClick={() => onRestack('forward')} aria-label={t('free.forward')}>
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button type="button" className={btn} onClick={() => onRestack('backward')} aria-label={t('free.backward')}>
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button type="button" className={btn} onClick={() => onRestack('back')} aria-label={t('free.sendBack')}>
            <ArrowDownToLine className="h-3.5 w-3.5" /> {t('free.back')}
          </button>
          <button type="button" className={btn} onClick={onFlow}>
            <Undo2 className="h-3.5 w-3.5" /> {t('free.toFlow')}
          </button>
        </div>
      )}
    </section>
  )
}

/** A percentage, written in on blur or Enter; Height (`optional`) may be left empty (as tall as its content). */
function PctField({ label, optional, value, disabled, onCommit }: { label: string; optional?: boolean; value: number | undefined; disabled: boolean; onCommit: (v: number | undefined) => void }) {
  const t = useTranslations('ui.siteEditor')
  const [draft, setDraft] = useState(value === undefined ? '' : String(value))
  const commit = () => {
    const typed = draft.trim()
    if (typed === '' && optional) return value !== undefined && onCommit(undefined)
    const n = Number(typed)
    if (Number.isFinite(n) && n !== value) onCommit(Math.max(-100, Math.min(200, n)))
  }
  return (
    <label className="flex items-center gap-1.5">
      <span className="w-12 text-xs text-foreground-secondary">{label}</span>
      <input
        inputMode="decimal"
        aria-label={`${label} (%)`}
        className="h-control w-16 rounded-md border border-border-default bg-surface px-2 text-xs text-foreground disabled:opacity-60"
        value={draft}
        placeholder={optional ? t('free.auto') : undefined}
        disabled={disabled}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => e.key === 'Enter' && commit()}
      />
      <span className="text-xs text-foreground-muted">%</span>
    </label>
  )
}

/** Whole degrees, written in on blur or Enter; the knob above the layer on the canvas turns it in 15° steps. */
function RotateField({ value, disabled, onCommit }: { value: number; disabled: boolean; onCommit: (deg: number) => void }) {
  const t = useTranslations('ui.siteEditor')
  const [draft, setDraft] = useState(String(value))
  const commit = () => {
    const n = Math.round(Number(draft.trim()))
    if (Number.isFinite(n) && n !== value) onCommit(Math.max(-180, Math.min(180, n)))
  }
  return (
    <label className="flex items-center gap-1.5">
      <span className="w-12 text-xs text-foreground-secondary">{t('free.rotate')}</span>
      <input
        inputMode="numeric"
        aria-label={t('free.rotation')}
        className="h-control w-16 rounded-md border border-border-default bg-surface px-2 text-xs text-foreground disabled:opacity-60"
        value={draft}
        disabled={disabled}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => e.key === 'Enter' && commit()}
      />
      <span className="text-xs text-foreground-muted">°</span>
    </label>
  )
}
