'use client'

import { useTranslations } from 'next-intl'
import { Empty, Section, type Col } from '@/components/admin/channels/ui'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { addressHasRegion } from '@/lib/shared/address-formats'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import type { AudienceData, ShareRow } from '@/lib/traffic/types'
import { Donut, HBars, PALETTE } from '@/components/admin/traffic/charts'
import { Note, rateText, ratio, useValueLabel } from './shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

const DEVICE_COLORS: Record<string, string> = { Mobile: '#3b82f6', Tablet: '#8b5cf6', Desktop: '#22c55e', Bot: '#6b7280' }

function ShareCard({ title, rows, colors }: { title: string; rows: ShareRow[]; colors?: Record<string, string> }) {
  const t = useTranslations('admin.marketing')
  const { count } = useStoreKpiFormats()
  const valueLabel = useValueLabel()
  const total = rows.reduce((s, r) => s + r.sessions, 0)
  const cols: Col<ShareRow>[] = [
    { key: 'key', label: title, render: r => valueLabel(r.key), sort: r => valueLabel(r.key) },
    { key: 'sessions', label: t('traffic.columns.sessions'), num: true, sort: r => r.sessions, render: r => count(r.sessions) },
    { key: 'share', label: t('traffic.columns.share'), num: true, sort: r => r.sessions, render: r => rateText(r.sessions, total, 0) },
    { key: 'conv', label: t('traffic.columns.conversion'), num: true, sort: r => ratio(r.convertedSessions, r.sessions) ?? -1, render: r => rateText(r.convertedSessions, r.sessions, 2) },
  ]
  return (
    <Section title={title}>
      {total === 0 ? (
        <Empty msg={t('traffic.shared.noSessions')} />
      ) : (
        <div className="space-y-4">
          <Donut size={110} segments={rows.slice(0, 8).map((r, i) => ({ label: valueLabel(r.key), value: r.sessions, color: colors?.[r.key] ?? PALETTE[i % PALETTE.length] }))} />
          <Table rows={rows} cols={cols} rowKey={r => r.key} pageSize={10} />
        </div>
      )}
    </Section>
  )
}

export default function AudienceTab({ data }: { data: AudienceData }) {
  const t = useTranslations('admin.marketing')
  const { count, money } = useStoreKpiFormats()
  // Many countries' addresses have no state; the card would only ever be empty there.
  const region = useStoreConfig().region
  // A country whose addresses name no state (most of Europe) has the towns card only.
  const states = useStoreIsIndia() || (data.states.length > 0 && !!region && addressHasRegion(region.country))
  const sessions = data.devices.reduce((s, r) => s + r.sessions, 0)
  if (!sessions && !data.states.length) return <Empty msg={t('traffic.emptySessionsOrders')} />
  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="traffic.audience.charts" kind="blocks" cols={3} className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 max-md:gap-4">
        <ShareCard title={t('traffic.columns.device')} rows={data.devices} colors={DEVICE_COLORS} />
        <ShareCard title={t('traffic.columns.browser')} rows={data.browsers} />
        <ShareCard title={t('traffic.columns.operatingSystem')} rows={data.os} />
        <ShareCard title={t('traffic.sections.newReturning')} rows={data.newReturning} colors={{ New: '#84cc16', Returning: '#3b82f6' }} />
        <ShareCard title={t('traffic.sections.loggedIn')} rows={data.loggedIn} colors={{ 'Signed in': '#a855f7', Guest: '#94a3b8' }} />
      </WidgetArea>

      <WidgetArea area="traffic.audience.places" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-md:gap-4">
        {states && (
          <Section title={t('traffic.sections.topStates')}>
            <HBars
              empty={t('traffic.audience.noStates')}
              rows={data.states.map(s => ({ key: s.key, label: s.key, value: s.orders, right: `${count(s.orders)} · ${money(s.revenue)}` }))}
            />
          </Section>
        )}
        <Section title={t('traffic.sections.topCities')}>
          <HBars
            color="rgba(59,130,246,0.6)"
            empty={t('traffic.audience.noStates')}
            rows={data.cities.map(s => ({ key: s.key, label: s.key, value: s.orders, right: `${count(s.orders)} · ${money(s.revenue)}` }))}
          />
        </Section>
      </WidgetArea>

      <Note>
        {t('traffic.audience.note')}
      </Note>
    </div>
  )
}
