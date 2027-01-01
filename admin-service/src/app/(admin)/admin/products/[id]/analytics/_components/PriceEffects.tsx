'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Card, DataTable, changeStr, numStr, type DataCol } from '@/components/admin/kit'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { delta } from '@/lib/overview/period'
import type { EffectSide, PriceEffect } from '@/lib/catalog/product-insights-shared'
import { price, wholeMoney } from './analytics'

const tone = (by: number) => (by > 0 ? 'text-green-700 dark:text-green-400' : by < 0 ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted')

/** What was sold a day before each change of the selling price against after it. `money`: the reader may see profit. */
export function PriceEffects({ effects, money }: { effects: PriceEffect[]; money: boolean }) {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  const cur = useStoreConfig().region?.currency
  const days = (n: number) => numStr(Math.round(n), cur)
  const perDay = (n: number) => numStr(n < 10 ? Math.round(n * 100) / 100 : Math.round(n), cur)

  const note = (e: PriceEffect) => {
    if (e.again != null) return t('products.analytics.changedAgain', { count: Math.max(1, Math.round(e.again)), shown: days(Math.max(1, e.again)) })
    if (!e.after) return t('products.analytics.tooEarly')
    if (!e.before) return t('products.analytics.noDaysBefore')
    return t('products.analytics.daysCompared', { before: days(e.before.days), after: days(e.after.days) })
  }
  const sides = (e: PriceEffect, of: (s: EffectSide) => number | null, text: (n: number) => string): ReactNode => {
    const a = e.before && of(e.before)
    const b = e.after && of(e.after)
    const by = delta(b, a)
    return (
      <span dir="ltr" className="whitespace-nowrap">
        {a == null ? '-' : text(a)} → {b == null ? '-' : text(b)}
        {by != null && by !== 0 && <span className={`block text-xs ${tone(by)}`}>{changeStr(by * 100, { plus: true, digits: 0 })}</span>}
      </span>
    )
  }

  const cols: DataCol<PriceEffect>[] = [
    {
      key: 'at',
      label: t('productForm.priceHistory.recordedAt'),
      wrap: true,
      render: e => (
        <>
          <span className="whitespace-nowrap">{f.date(e.at)}</span>
          <span className="block text-xs font-normal text-foreground-muted">{note(e)}</span>
        </>
      ),
    },
    {
      key: 'price',
      label: t('productForm.priceHistory.price'),
      num: true,
      render: e => (
        <span dir="ltr" className="whitespace-nowrap">
          {price(e.from, cur)} → {price(e.to, cur)}
          {e.change ? <span className="block text-xs text-foreground-muted">{changeStr(e.change, { plus: true })}</span> : null}
        </span>
      ),
    },
    { key: 'units', label: t('products.analytics.unitsADay'), num: true, render: e => sides(e, s => s.units, perDay) },
    { key: 'revenue', label: t('products.analytics.revenueADay'), num: true, render: e => sides(e, s => s.revenue, n => wholeMoney(n, cur)) },
    ...(money ? [{ key: 'profit', label: t('products.analytics.profitADay'), num: true, render: (e: PriceEffect) => sides(e, s => s.profit, n => wholeMoney(n, cur)) }] : []),
    { key: 'by', label: t('productForm.priceHistory.by'), wrap: true, hideBelow: 'lg', render: e => e.by ?? <span className="text-foreground-muted">-</span> },
  ]
  return (
    <Card flush title={t('products.analytics.effects')} hint={t('products.analytics.effectsHint')}>
      <DataTable bare paged autoCards sortNs="effects" rows={effects} cols={cols} rowKey={e => e.id} empty={t('products.analytics.noChanges')} />
    </Card>
  )
}
