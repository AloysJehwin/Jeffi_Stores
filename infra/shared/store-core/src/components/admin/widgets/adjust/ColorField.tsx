'use client'

import { Check, Slash } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { PALETTE, PALETTE_KEYS } from '@/lib/dashboards/format'

// phone-controls: keep (colour swatches: 40 on phones, the floor the standard gives swatches)
const DOT = 'relative hit-44 inline-flex h-8 w-8 max-md:h-10 max-md:w-10 shrink-0 items-center justify-center rounded-full border border-border-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-elevated'

/** The chart palette, a colour of one's own, or none (the card's usual one). */
export function ColorField({ value, onChange, label }: { value: string | undefined; onChange: (color: string | undefined) => void; label: string }) {
  // i18n-keys: admin.adjust.colors.*
  const t = useTranslations('admin.adjust')
  const own = value?.startsWith('#') ? value : undefined
  const mark = <Check className="h-4 w-4 text-white drop-shadow" aria-hidden />
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2.5">
      <button type="button" aria-pressed={!value} aria-label={t('noColor')} title={t('noColor')} onClick={() => onChange(undefined)} className={`${DOT} bg-surface text-foreground-muted ${value ? '' : 'ring-2 ring-accent-500'}`}>
        <Slash className="h-4 w-4" aria-hidden />
      </button>
      {PALETTE_KEYS.map((k) => (
        <button key={k} type="button" aria-pressed={value === k} aria-label={t(`colors.${k}`)} title={t(`colors.${k}`)} onClick={() => onChange(k)} className={DOT} style={{ background: PALETTE[k] }}>
          {value === k && mark}
        </button>
      ))}
      <label title={t('ownColor')} className={`${DOT} cursor-pointer overflow-hidden focus-within:ring-2 focus-within:ring-accent-500`} style={{ background: own ?? 'conic-gradient(rgb(239 68 68), rgb(234 179 8), rgb(16 185 129), rgb(59 130 246), rgb(168 85 247), rgb(239 68 68))' }}>
        {own && mark}
        <input type="color" aria-label={t('ownColor')} value={own ?? '#3b82f6'} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </label>
    </div>
  )
}
