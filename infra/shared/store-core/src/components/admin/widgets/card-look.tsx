'use client'

import { useCallback } from 'react'
import type { CardLook } from '@/components/admin/kit/card-slot'
import { useAp } from '@/contexts/AdminHostContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { colorOf } from '@/lib/dashboards/format'
import { resolveRange } from '@/lib/dashboards/ranges'
import type { AlertRule, AlertTone, WidgetConfig } from '@/lib/dashboards/types'
import type { WidgetContext } from '@/lib/dashboards/widget-query'
import { istToday, type Period } from '@/lib/overview/period'
import { CARD_ICON } from './card-icons'

export const TONE_COLOR: Record<AlertTone, string> = { red: 'rgb(220 38 38)', amber: 'rgb(217 119 6)', green: 'rgb(22 163 74)' }

/** The first rule `value` meets. */
export const hitRule = (rules: AlertRule[] | undefined, value: number | null | undefined): AlertRule | undefined =>
  value == null ? undefined : rules?.find((r) => (r.op === 'lt' ? value < r.value : value > r.value))

/** Colour of the first rule `value` meets. */
export function alertColor(rules: AlertRule[] | undefined, value: number | null | undefined): string | undefined {
  const hit = hitRule(rules, value)
  return hit && TONE_COLOR[hit.tone]
}

/** A list a card leads to, over the card's own dates (?from&to, as the admin's lists and pages read them). */
export function withDates(link: string, p: Period | null | undefined): string {
  if (!p || /[?&](from|to)=/.test(link)) return link
  return `${link}${link.includes('?') ? '&' : '?'}from=${p.from}&to=${p.to}`
}

/** How a card's settings dress it (kit/card-slot); with the page's dates, its link opens the list over the card's. */
export function useCardLook(): (cfg: WidgetConfig, ctx?: WidgetContext) => CardLook {
  const ap = useAp()
  const region = useStoreConfig().region
  const today = istToday(new Date(), region?.timeZone)
  return useCallback(
    (cfg, ctx) => {
      const dates = !ctx ? null : cfg.series?.length ? resolveRange(cfg.range, ctx.period, today, region?.fyStartMonth) : ctx.period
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
        href: cfg.link && ap(withDates(cfg.link, dates)),
      }
    },
    [ap, today, region?.fyStartMonth]
  )
}
