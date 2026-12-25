'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { numStr, rs } from '@/components/admin/kit/format'
import AdminSelect from '@/components/admin/AdminSelect'
import { useOwnCard } from '@/components/admin/kit/own-card'
import type { BreakdownSlice } from '@/lib/queries'

// Product breakdown chart — horizontal bars (hand-rolled, no charting library; matches the
// house style). A selector switches between Category / Brand / Stock breakdowns. All three
// datasets are passed in, so switching is instant (no server round-trip).

export default function ProductBreakdownChart({
  byCategory,
  byBrand,
  byStock,
  byInventoryValue,
}: {
  byCategory: BreakdownSlice[]
  byBrand: BreakdownSlice[]
  byStock: BreakdownSlice[]
  byInventoryValue: BreakdownSlice[]
}) {
  const t = useTranslations('admin.commerce')
  const views = [
    { value: 'category', label: t('breakdownChart.byCategory') },
    { value: 'brand', label: t('breakdownChart.byBrand') },
    { value: 'stock', label: t('breakdownChart.byStock') },
    { value: 'inventory', label: t('breakdownChart.topValue') },
  ]
  const [view, setView] = useState('category')
  const isMoney = view === 'inventory'
  const currency = useStoreConfig().region?.currency
  const data =
    view === 'brand' ? byBrand : view === 'stock' ? byStock : view === 'inventory' ? byInventoryValue : byCategory
  const rows = data.filter(d => d.value > 0)
  const max = Math.max(1, ...rows.map(d => d.value))
  const total = rows.reduce((s, d) => s + d.value, 0)

  // India's chart has always read "Rs. 1,234"; abroad the store's sign.
  const fmt = (v: number) =>
    isMoney ? (currency && currency !== DEFAULT_CURRENCY ? rs(v, currency) : `Rs. ${numStr(Math.round(v))}`) : numStr(v, currency)
  const { attrs, note, titleIcon } = useOwnCard()

  return (
    <div {...attrs} className="bg-surface-elevated border border-border-default rounded-xl p-4 h-full flex flex-col overflow-hidden">
      <div className="flex items-center justify-between mb-2 flex-shrink-0 gap-2">
        <p className="text-sm font-semibold text-foreground">
          {titleIcon}
          {t('breakdownChart.title')}
          {note}
        </p>
        <AdminSelect xs value={view} options={views} onChange={setView} className="w-32" />
      </div>

      {rows.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-sm text-foreground-muted">{t('breakdownChart.noData')}</div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto pe-1 space-y-2">
          {rows.map(row => {
            const pct = Math.round((row.value / max) * 100)
            const share = total > 0 ? Math.round((row.value / total) * 100) : 0
            return (
              <div key={row.label} className="group">
                <div className="flex items-center justify-between text-xs mb-0.5">
                  <span className="min-w-0 text-foreground-secondary truncate me-2" title={row.label}>{row.label}</span>
                  <span className="text-foreground-muted flex-shrink-0">
                    {fmt(row.value)}
                    {!isMoney && <span className="ms-1 text-[10px]">({share}%)</span>}
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-surface-secondary overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${Math.max(2, pct)}%`, backgroundColor: row.color }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
