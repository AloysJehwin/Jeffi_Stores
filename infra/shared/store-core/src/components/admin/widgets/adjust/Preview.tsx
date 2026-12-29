'use client'

import { useState, type ReactNode } from 'react'
import { Monitor, Smartphone } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { CardWidth, WidgetConfig } from '@/lib/dashboards/types'

// The card as it will stand on the page, with its real numbers. It is a picture: nothing in it can be pressed.

/** For a picture's ref: nothing in it takes focus or clicks. (As a prop, React 18 and 19 want different values.) */
export const inert = (el: HTMLElement | null) => el?.setAttribute('inert', '')

const SHARE: Record<CardWidth, number> = { 1: 0.25, t1: 1 / 3, 2: 0.5, t2: 2 / 3, 3: 0.75, 4: 1 }
const GAP = 16
/** A page's width on a phone, and of one of its two columns of KPI cards. */
const PHONE = 343
const PHONE_HALF = 166

export function Preview({ cfg, tile, pageWidth, cardWidth, phoneOnly, caption, children }: { cfg: WidgetConfig; /** Stands in a row of KPI cards. */ tile: boolean; /** How wide the section is on the page. */ pageWidth: number; /** How wide the card is there now. */ cardWidth?: number; phoneOnly: boolean; caption?: ReactNode; children: ReactNode }) {
  const t = useTranslations('admin.adjust')
  const [phone, setPhone] = useState(false)
  const small = phone || phoneOnly
  const half = tile || (cfg.type === 'tile' && cfg.w === 1)
  const width = small ? (half ? PHONE_HALF : PHONE) : tile ? (cardWidth ?? 240) : pageWidth * SHARE[cfg.w] - (cfg.w === 4 ? 0 : GAP)
  const device = (on: boolean, to: boolean, name: string, Icon: typeof Monitor) => (
    <button type="button" aria-pressed={on} aria-label={name} title={name} onClick={() => setPhone(to)} className={`control-sm control-icon ${on ? 'bg-surface-elevated text-foreground shadow-sm' : 'text-foreground-muted hover:text-foreground'}`}>
      <Icon className="h-4 w-4" />
    </button>
  )
  return (
    <section aria-label={t('preview')} className="flex min-w-0 flex-col">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('preview')}</h3>
        {!phoneOnly && (
          <div role="group" aria-label={t('device')} className="flex gap-0.5 rounded-lg border border-border-default bg-surface-secondary p-0.5">
            {device(!phone, false, t('computer'), Monitor)}
            {device(phone, true, t('phone'), Smartphone)}
          </div>
        )}
      </div>
      <div key={cfg.id} ref={inert} data-part="preview" className="mx-auto max-w-full" style={{ width: Math.round(width) }}>
        {children}
      </div>
      {caption && <p className="mt-3 text-center text-xs text-foreground-muted"><bdi>{caption}</bdi></p>}
    </section>
  )
}
