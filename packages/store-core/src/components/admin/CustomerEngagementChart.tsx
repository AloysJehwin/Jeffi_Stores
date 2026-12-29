'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { useOwnCard } from '@/components/admin/kit/own-card'
import type { BreakdownSlice } from '@/lib/queries'

// Customer engagement chart — horizontal bars (hand-rolled, no charting library; matches the
// house style / ProductBreakdownChart). A selector switches between engagement segments and
// notification-channel preference. Both datasets are passed in, so switching is instant.

// i18n-keys: admin.customers.engagement.chart.view.*
const VIEWS = ['segments', 'channel']

// The queries return English slice labels; the built-in ones are translated, brand names stay as sent.
// i18n-keys: admin.customers.engagement.chart.slice.*
const SLICE_KEYS: Record<string, string> = {
  Loyal: 'loyal', Repeat: 'repeat', 'One-time': 'oneTime', New: 'new', 'At risk': 'atRisk', Dormant: 'dormant', Lead: 'lead', Email: 'email', // i18n-ignore
}

export default function CustomerEngagementChart({
  segments,
  channelMix,
  customers,
}: {
  segments: BreakdownSlice[]
  channelMix: BreakdownSlice[]
  /** How many customers the groups are drawn from: one can be in several, so the shares are of these. */
  customers: number
}) {
  const t = useTranslations('admin.customers')
  const sliceLabel = (label: string) => (SLICE_KEYS[label] ? t(`engagement.chart.slice.${SLICE_KEYS[label]}`) : label)
  const [view, setView] = useState('segments')
  const data = view === 'channel' ? channelMix : segments
  const rows = data.filter(d => d.value > 0)
  const max = Math.max(1, ...rows.map(d => d.value))
  const { attrs, note, titleIcon } = useOwnCard()

  return (
    <div {...attrs} className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5 h-full min-h-[220px] flex flex-col overflow-hidden">
      <div className="flex items-center justify-between mb-2 flex-shrink-0 gap-2">
        <p className="text-sm font-semibold text-foreground max-md:flex-1">
          {titleIcon}
          {t('engagement.chart.title')}
          {note}
        </p>
        <AdminSelect xs value={view} options={VIEWS.map(v => ({ value: v, label: t(`engagement.chart.view.${v}`) }))} onChange={setView} className="w-32 max-md:w-auto max-md:min-w-0 max-md:max-w-[60%]" />
      </div>

      {rows.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-sm text-foreground-muted">{t('engagement.chart.empty')}</div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto pe-1 space-y-2">
          {rows.map(row => {
            const pct = Math.round((row.value / max) * 100)
            const share = customers > 0 ? Math.round((row.value / customers) * 100) : 0
            return (
              <div key={row.label} className="group">
                <div className="flex items-center justify-between text-xs mb-0.5">
                  <span title={sliceLabel(row.label)} className="text-foreground-secondary truncate me-2">{sliceLabel(row.label)}</span>
                  <span className="text-foreground-muted flex-shrink-0">
                    {formatNumber(row.value)}
                    <span className="ms-1 text-[10px]">({share}%)</span>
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
