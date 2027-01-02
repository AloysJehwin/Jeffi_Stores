'use client'

import type { CSSProperties } from 'react'
import { useTranslations } from 'next-intl'
import { formatPercent } from '@jeffi/i18n'
import { shareOff } from '@controller/lib/region/list-price'

/** A plan's regular price struck through, and the share off it, above the price charged (lib/region/list-price.ts). */
export default function ListPrice({ list, price, money, className = '', style }: { list: number; price: number; money: (n: number) => string; className?: string; style?: CSSProperties }) {
  const t = useTranslations('controller.ecom')
  return (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-sm ${className}`} style={style} data-list-price>
      <span className="sr-only">{t('pricing.wasPrice', { price: money(list) })}</span>
      <span aria-hidden className="line-through tabular-nums">{money(list)}</span>
      <span className="rounded-full px-2 py-0.5 text-[11px] font-bold org-amber-soft org-amber-text">{t('apps.words.pctOff', { pct: formatPercent(shareOff(price, list), 0) })}</span>
    </div>
  )
}
