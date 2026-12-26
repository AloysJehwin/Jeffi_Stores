'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { SegmentedPills } from '@/components/admin/dashboard'
import { DonutSplit } from '@/components/admin/kit/charts'
import type { ChannelRow, SignupMethodRow } from '@/lib/crm/overview'
import type { GeoRow } from '@/lib/shared/crm-insights-shared'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { addressHasRegion } from '@/lib/shared/address-formats'
import { BoardCard, EmptyNote, Meter, SERIES, STAGE_COLOR, accent, sum, useBoardFormats } from './ui'

const PALETTE = [accent(500), SERIES.returning, SERIES.warn, STAGE_COLOR.loyal, SERIES.bad, SERIES.muted]

/** Translated name for a stored key, or the key itself when it is one we have no word for. */
function useLabel(prefix: string) {
  const t = useTranslations('admin.customers')
  return (key: string) => (t.has(`${prefix}.${key}`) ? t(`${prefix}.${key}`) : key.replace(/_/g, ' '))
}

/** Revenue by the channel each order came through. */
export function ChannelsCard({ rows }: { rows: ChannelRow[] }) {
  const { inrShort, num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  // i18n-keys: admin.customers.crmBoard.sources.channel.*
  const label = useLabel('crmBoard.sources.channel')
  const revenue = sum(rows.map(r => r.revenue))
  return (
    <BoardCard title={t('crmBoard.sources.channels')} hint={t('crmBoard.sources.channelsHint')}>
      {!rows.length ? (
        <EmptyNote>{t('crmBoard.sources.noOrders')}</EmptyNote>
      ) : (
        <>
          <DonutSplit size={112} centerValue={inrShort(revenue)} centerLabel={t('crmBoard.sources.revenue')} segments={rows.map((r, i) => ({ label: label(r.source), value: r.revenue, color: PALETTE[i % PALETTE.length] }))} />
          <ul className="mt-4 space-y-1 border-t border-border-default pt-3 text-[11px]">
            {rows.map((r, i) => (
              <li key={r.source} className="flex items-center gap-2">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                <span className="min-w-0 flex-1 truncate text-foreground-secondary">{label(r.source)}</span>
                <span className="tabular-nums text-foreground-muted">{t('crmBoard.sources.channelLine', { customers: num(r.customers), orders: num(r.orders) })}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </BoardCard>
  )
}

/** How this period's sign-ups created their account. */
export function SignupsCard({ rows }: { rows: SignupMethodRow[] }) {
  const { num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  // i18n-keys: admin.customers.crmBoard.sources.method.*
  const label = useLabel('crmBoard.sources.method')
  const total = sum(rows.map(r => r.customers))
  return (
    <BoardCard title={t('crmBoard.sources.signups')} hint={t('crmBoard.sources.signupsHint', { n: num(total) })}>
      {!total ? (
        <EmptyNote>{t('crmBoard.sources.noSignups')}</EmptyNote>
      ) : (
        <div className="space-y-3">
          {rows.map((r, i) => (
            <div key={r.method}>
              <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                <span className="text-foreground-secondary">{label(r.method)}</span>
                <span className="tabular-nums">
                  <b className="font-semibold text-foreground">{num(r.customers)}</b>
                  <span className="ms-1.5 text-[11px] text-foreground-muted">{Math.round((r.customers / total) * 100)}%</span>
                </span>
              </div>
              <Meter value={r.customers / total} color={PALETTE[i % PALETTE.length]} thick />
            </div>
          ))}
        </div>
      )}
    </BoardCard>
  )
}

type Geo = 'states' | 'cities'

/** Where customers live, by state or city. */
export function GeographyCard({ states, cities, windowNote }: { states: GeoRow[]; cities: GeoRow[]; windowNote?: string }) {
  const { inrShort, num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  const [picked, setBy] = useState<Geo>('states')
  // A country whose addresses name no state (most of Europe) has towns only.
  const region = useStoreConfig().region
  const townsOnly = !!region && !addressHasRegion(region.country)
  const by: Geo = townsOnly ? 'cities' : picked
  const rows = (by === 'states' ? states : cities).slice(0, 7)
  const max = Math.max(1, ...rows.map(r => r.customers))
  return (
    <BoardCard
      title={t('crmBoard.sources.geography')}
      hint={windowNote}
      action={
        townsOnly ? undefined : <SegmentedPills
          size="sm"
          ariaLabel={t('crmBoard.sources.geography')}
          options={[
            { value: 'states', label: t('crmBoard.sources.states') },
            { value: 'cities', label: t('crmBoard.sources.cities') },
          ]}
          value={by}
          onChange={setBy}
        />
      }
    >
      {!rows.length ? (
        <EmptyNote>{t('crmBoard.sources.noPlaces')}</EmptyNote>
      ) : (
        <div className="space-y-2.5">
          {rows.map(r => (
            <div key={`${r.name}-${r.state ?? ''}`} className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_auto] items-center gap-2 text-[11px]">
              <span title={r.state ? `${r.name}, ${r.state}` : r.name} className="truncate text-foreground-secondary">{r.name}</span>
              <Meter value={r.customers / max} color={accent(500)} thick />
              <span className="text-end tabular-nums">
                <b className="font-semibold text-foreground">{num(r.customers)}</b>
                <span className="ms-1.5 text-foreground-muted">{inrShort(r.revenue)}</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </BoardCard>
  )
}
