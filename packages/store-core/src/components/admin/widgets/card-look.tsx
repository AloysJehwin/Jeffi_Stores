'use client'

import { useCallback } from 'react'
import type { CardLook } from '@/components/admin/kit/card-slot'
import { useAp } from '@/contexts/AdminHostContext'
import { colorOf } from '@/lib/dashboards/format'
import type { AlertRule, AlertTone, WidgetConfig } from '@/lib/dashboards/types'
import { CARD_ICON } from './card-icons'

export const TONE_COLOR: Record<AlertTone, string> = { red: 'rgb(220 38 38)', amber: 'rgb(217 119 6)', green: 'rgb(22 163 74)' }

/** Colour of the first rule `value` meets. */
export function alertColor(rules: AlertRule[] | undefined, value: number | null | undefined): string | undefined {
  if (value == null) return undefined
  const hit = rules?.find((r) => (r.op === 'lt' ? value < r.value : value > r.value))
  return hit && TONE_COLOR[hit.tone]
}

/** How a card's settings dress it (kit/card-slot). */
export function useCardLook(): (cfg: WidgetConfig) => CardLook {
  const ap = useAp()
  return useCallback(
    (cfg) => {
      const Icon = cfg.icon && CARD_ICON[cfg.icon]
      return {
        color: cfg.color && colorOf(cfg.color, 0),
        tint: cfg.tint,
        size: cfg.size,
        hideDelta: cfg.show?.delta === false,
        hideSub: cfg.show?.sub === false,
        hideIcon: cfg.show?.icon === false,
        icon: Icon && <Icon />,
        note: cfg.note,
        href: cfg.link && ap(cfg.link),
      }
    },
    [ap]
  )
}
