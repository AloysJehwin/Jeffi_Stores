'use client'

import { useTranslations } from 'next-intl'
import { Empty, Section, type Col } from '@/components/admin/channels/ui'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import type { BehaviourData, PageRow } from '@/lib/traffic/types'
import { Donut, HBars, Heatmap, PALETTE } from '@/components/admin/traffic/charts'
import { Note, rateText, ratio } from './shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

type Landing = BehaviourData['landing'][number]

export default function BehaviourTab({ data }: { data: BehaviourData }) {
  const t = useTranslations('admin.marketing')
  const india = useStoreIsIndia()
  const { count, money } = useStoreKpiFormats()
  if (!data.pages.length) return <Empty msg={t('traffic.behaviour.empty')} />

  const pageCols: Col<PageRow>[] = [
    { key: 'path', label: t('traffic.columns.page'), render: r => <span className="break-all">{r.path}</span>, sort: r => r.path },
    { key: 'views', label: t('traffic.columns.views'), num: true, sort: r => r.views, render: r => count(r.views) },
    { key: 'sessions', label: t('traffic.columns.sessions'), num: true, sort: r => r.sessions, render: r => count(r.sessions) },
    { key: 'entries', label: t('traffic.columns.entries'), num: true, sort: r => r.entries, render: r => count(r.entries) },
    { key: 'exits', label: t('traffic.columns.exits'), num: true, sort: r => r.exits, render: r => count(r.exits) },
    { key: 'exitRate', label: t('traffic.columns.exitRate'), num: true, sort: r => ratio(r.exits, r.views) ?? -1, render: r => rateText(r.exits, r.views) },
  ]
  const landingCols: Col<Landing>[] = [
    { key: 'path', label: t('traffic.columns.landingPage'), render: r => <span className="break-all">{r.path}</span>, sort: r => r.path },
    { key: 'sessions', label: t('traffic.columns.sessions'), num: true, sort: r => r.sessions, render: r => count(r.sessions) },
    { key: 'bounce', label: t('traffic.columns.bounce'), num: true, sort: r => ratio(r.bounces, r.sessions) ?? -1, render: r => rateText(r.bounces, r.sessions) },
    { key: 'conv', label: t('traffic.columns.conversion'), num: true, sort: r => ratio(r.convertedSessions, r.sessions) ?? -1, render: r => rateText(r.convertedSessions, r.sessions, 2) },
    { key: 'revenue', label: t('traffic.columns.revenueTracked'), num: true, sort: r => r.revenue, render: r => money(r.revenue) },
  ]
  const totalViews = data.pageTypes.reduce((s, r) => s + r.views, 0)

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="traffic.behaviour.pages" kind="blocks" cols={1} className="space-y-5 max-md:space-y-4" outside>
      <Section title={t('traffic.sections.topPages')}>
        <Table rows={data.pages} cols={pageCols} rowKey={r => r.path} />
      </Section>

      <Section title={t('traffic.sections.landingPages')}>
        <Table rows={data.landing} cols={landingCols} rowKey={r => r.path} empty={t('traffic.noSessionsYet')} />
      </Section>
      </WidgetArea>

      <WidgetArea area="traffic.behaviour.charts" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-md:gap-4">
        <Section title={t('traffic.sections.viewsByPageType')}>
          <Donut
            segments={data.pageTypes.map((p, i) => ({
              // i18n-keys: admin.marketing.traffic.pageTypes.*
              label: t.has(`traffic.pageTypes.${p.page}`) ? t(`traffic.pageTypes.${p.page}`) : p.page,
              value: p.views,
              color: PALETTE[i % PALETTE.length],
            }))}
          />
          {totalViews > 0 && <Note>{t('traffic.behaviour.notTracked')}</Note>}
        </Section>
        <Section title={t('traffic.sections.sessionDepth')}>
          <HBars
            empty={t('traffic.noSessionsYet')}
            rows={data.depth.map(d => ({ key: d.bucket, label: t(d.bucket === '1' ? 'traffic.behaviour.onePage' : 'traffic.behaviour.manyPages', { bucket: d.bucket }), value: d.sessions }))}
          />
        </Section>
      </WidgetArea>

      <WidgetArea area="traffic.behaviour.heatmap" kind="blocks" cols={1}>
      <Section title={india ? t('traffic.sections.heatmap') : t('traffic.abroad.heatmap')}>
        <Heatmap cells={data.heatmap} />
      </Section>
      </WidgetArea>

      <Note>
        {t('traffic.behaviour.note')}
      </Note>
    </div>
  )
}
