'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowLeft, Loader2, RefreshCw, Shuffle, Sparkles } from 'lucide-react'
import { paletteFrom } from '@jeffi/site-blocks'
import { fieldInput, fieldRow, ghostBtn, secondaryBtn } from '../ui'
import { PopCheck } from '../fx'
import type { DesignDirection } from '@/lib/site/studio/types'
import { MiniUi } from './StylePreview'

// Design directions: three looks, each with its palette, its font pair shown in those fonts and a layout feel. The
// owner can shuffle a look's colours, ask for a different look, or say what they want in their own words.

/** A look drawn small: a sample in its fonts and buttons, and its palette. */
export function DirectionLook({ d, storeName }: { d: DesignDirection; storeName: string }) {
  const t = useTranslations('controller.ecom')
  const th = d.theme
  const p = paletteFrom(th.primary)
  const a = paletteFrom(th.accent)
  const n = paletteFrom(th.neutral)
  const swatches = [p[600], p[500], p[100], a[500], n[700], n[50]]
  return (
    <>
      <div className="relative">
        <MiniUi
          title={storeName}
          className="min-h-[8.5rem]"
          look={{ display: th.fontDisplay, body: th.fontBody, bg: n[50], ink: n[900], primary: p[500], accent: a[500], radius: th.radius, buttonShape: th.buttonShape, buttonStyle: th.buttonStyle, cardStyle: th.cardStyle, shadow: th.shadow, headingCase: th.headingCase, headingTracking: th.headingTracking }}
        />
      </div>
      <div className="flex h-7" aria-label={t('studio.directions.palette', { primary: th.primary, accent: th.accent, neutral: th.neutral })}>
        {swatches.map((c, i) => (
          <span key={i} className="flex-1" style={{ background: c }} />
        ))}
      </div>
    </>
  )
}

function DirectionCard({
  d,
  storeName,
  selected,
  busy,
  onSelect,
  onShuffle,
  onNew,
  disabled,
  order,
}: {
  d: DesignDirection
  storeName: string
  selected: boolean
  busy: 'shuffle' | 'new' | null
  onSelect: () => void
  onShuffle: () => void
  onNew: () => void
  disabled: boolean
  order: number
}) {
  const t = useTranslations('controller.ecom')
  return (
    <div
      className={`org-square ecom-lift relative flex min-w-0 flex-col overflow-hidden rounded-2xl max-md:rounded-xl border-2 bg-surface-elevated transition-colors motion-safe:animate-fade-in-up ${selected ? 'border-[var(--org-burgundy)]' : 'border-border-default'}`}
      style={{ animationDelay: `${order * 90}ms`, animationDuration: '500ms', animationFillMode: 'backwards' }}
    >
      <button type="button" onClick={onSelect} disabled={disabled} aria-pressed={selected} className="org-square ecom-focus flex flex-1 flex-col text-start disabled:cursor-not-allowed">
        <DirectionLook d={d} storeName={storeName} />
        <div className="flex-1 p-4 pe-10">
          {d.reference && <span className="org-sand mb-1.5 inline-block max-w-full truncate rounded-full px-2 py-0.5 text-[11px] font-semibold text-foreground-secondary" title={d.reference}>{t('studio.directions.from', { reference: d.reference })}</span>}
          <div className="break-words text-sm font-semibold text-foreground">{d.name}</div>
          <p className="mt-1 line-clamp-5 text-xs text-foreground-secondary" title={d.layoutFeel}>
            {d.layoutFeel}
          </p>
          <p className="mt-2 line-clamp-3 text-xs text-foreground-muted" title={d.rationale}>
            {d.rationale}
          </p>
        </div>
      </button>
      {selected && <PopCheck className="pointer-events-none absolute end-3 top-3 h-6 w-6 bg-[var(--org-gold)] text-[var(--org-burgundy-deep)]" iconClassName="h-3.5 w-3.5" />}
      <div className="flex border-t border-border-default">
        <button type="button" onClick={onShuffle} disabled={disabled || !!busy} className="org-square ecom-focus ecom-hover flex min-w-0 flex-1 items-center justify-center gap-1.5 px-2 py-2.5 max-md:min-h-control text-xs font-semibold text-foreground-secondary hover:text-foreground disabled:opacity-40">
          {busy === 'shuffle' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Shuffle className="h-3.5 w-3.5" />} {t('studio.directions.shuffle')}
        </button>
        <button type="button" onClick={onNew} disabled={disabled || !!busy} className="org-square ecom-focus ecom-hover flex min-w-0 flex-1 items-center justify-center gap-1.5 border-s border-border-default px-2 py-2.5 max-md:min-h-control text-xs font-semibold text-foreground-secondary hover:text-foreground disabled:opacity-40">
          {busy === 'new' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} {t('studio.directions.newDirection')}
        </button>
      </div>
    </div>
  )
}

export default function DirectionsStep({
  directions,
  chosenId,
  storeName,
  locked,
  onChoose,
  onShuffle,
  onNew,
  onAsk,
  onBack,
  footer,
}: {
  directions: DesignDirection[]
  chosenId: string | null
  storeName: string
  locked: boolean
  onChoose: (i: number) => Promise<void>
  onShuffle: (i: number) => Promise<void>
  onNew: (i: number, ask?: string) => Promise<void>
  onAsk: (ask: string) => Promise<void>
  onBack: () => void
  footer: React.ReactNode
}) {
  const [busy, setBusy] = useState<{ i: number; kind: 'shuffle' | 'new' } | null>(null)
  const [ask, setAsk] = useState('')
  const [asking, setAsking] = useState(false)
  const t = useTranslations('controller.ecom')
  const run = async (i: number, kind: 'shuffle' | 'new') => {
    setBusy({ i, kind })
    try {
      await (kind === 'shuffle' ? onShuffle(i) : onNew(i, ask.trim() || undefined))
    } finally {
      setBusy(null)
    }
  }
  return (
    <div>
      {/* Each look's fonts, so the pairs show in their own type. */}
      {directions.map(d => (
        <link key={d.id} rel="stylesheet" href={d.fontsHref} />
      ))}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {directions.map((d, i) => (
          <DirectionCard
            key={d.id}
            order={i}
            d={d}
            storeName={storeName}
            selected={d.id === chosenId}
            busy={busy?.i === i ? busy.kind : null}
            disabled={locked || asking}
            onSelect={() => onChoose(i)}
            onShuffle={() => run(i, 'shuffle')}
            onNew={() => run(i, 'new')}
          />
        ))}
      </div>

      {!locked && (
        <form
          noValidate
          className="mt-5 flex flex-col gap-2 sm:flex-row"
          onSubmit={async e => {
            e.preventDefault()
            if (!ask.trim()) return
            setAsking(true)
            try {
              await onAsk(ask.trim())
            } finally {
              setAsking(false)
            }
          }}
        >
          <label htmlFor="studio-ask" className="sr-only">
            {t('studio.directions.askLabel')}
          </label>
          <input
            id="studio-ask"
            className={`${fieldInput} min-w-0 flex-1`}
            maxLength={300}
            value={ask}
            onChange={e => setAsk(e.target.value)}
            placeholder={t('studio.directions.askPlaceholder')}
          />
          <button type="submit" disabled={asking || !ask.trim()} className={`${secondaryBtn} ${fieldRow}`}>
            {asking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {asking ? t('studio.directions.designing') : t('studio.directions.showNew')}
          </button>
        </form>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onBack} className={ghostBtn}>
          <ArrowLeft className="h-4 w-4" /> {t('studio.phase.plan')}
        </button>
        {footer}
      </div>
    </div>
  )
}

