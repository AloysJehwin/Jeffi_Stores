'use client'

import { useTranslations } from 'next-intl'
import { Empty, Section, Table, count, type Col } from '@/components/admin/channels/ui'
import { HBars, Heatmap, chartColor } from '@/components/admin/traffic/charts'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { EcomBehaviour } from '@controller/lib/marketing/ecom-traffic/types'
import { Note, rateText, ratio } from './shared'

// The report's bucket ids, to their catalog keys.
const SCROLL_KEYS: Record<string, string> = { '0-24': 'underQuarter', '25-49': 'quarterToHalf', '50-74': 'halfToThreeQuarters', '75-99': 'most', '100': 'all' }
const ENGAGE_KEYS: Record<string, string> = { '<10s': 'under10s', '10-30s': 's10to30', '30s-1m': 's30to60', '1-3m': 'm1to3', '3-10m': 'm3to10', '10m+': 'over10m' }

type Landing = EcomBehaviour['landing'][number]
type Page = EcomBehaviour['pages'][number]

export default function BehaviourTab({ data }: { data: EcomBehaviour }) {
  const t = useTranslations('controller.marketing')
  const visits = data.scroll.reduce((s, r) => s + r.sessions, 0)
  if (!visits) return <Empty msg={t('traffic.noVisitsPeriod')} />

  const visitsLabel = t('traffic.cols.visits')
  const landingCols: Col<Landing>[] = [
    { key: 'path', wrap: true, label: t('traffic.behaviour.cols.landingPage'), render: r => <span className="break-all">{r.path}</span>, sort: r => r.path },
    { key: 'sessions', label: visitsLabel, num: true, sort: r => r.sessions, render: r => count(r.sessions) },
    { key: 'engaged', label: t('traffic.cols.engaged'), num: true, sort: r => ratio(r.engaged, r.sessions) ?? -1, render: r => rateText(r.engaged, r.sessions, 0) },
    { key: 'conv', label: t('traffic.cols.signupRate'), num: true, sort: r => ratio(r.signups, r.sessions) ?? -1, render: r => rateText(r.signups, r.sessions, 1) },
    { key: 'signups', label: t('traffic.cols.signups'), num: true, sort: r => r.signups, render: r => count(r.signups) },
  ]
  const pageCols: Col<Page>[] = [
    { key: 'path', wrap: true, label: t('traffic.behaviour.cols.page'), render: r => <span className="break-all">{r.path}</span>, sort: r => r.path },
    { key: 'views', label: t('traffic.cols.views'), num: true, sort: r => r.views, render: r => count(r.views) },
    { key: 'sessions', label: visitsLabel, num: true, sort: r => r.sessions, render: r => count(r.sessions) },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="console.marketing.traffic.behaviour.charts" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-md:gap-4">
        <Section key="scroll" title={t('traffic.behaviour.scrollTitle')}>
          {/* i18n-keys: controller.marketing.traffic.behaviour.scroll.* */}
          <HBars rows={data.scroll.map(r => ({ key: r.bucket, label: SCROLL_KEYS[r.bucket] ? t(`traffic.behaviour.scroll.${SCROLL_KEYS[r.bucket]}`) : r.bucket, value: r.sessions, right: `${count(r.sessions)} · ${rateText(r.sessions, visits, 0)}` }))} />
        </Section>
        <Section key="time" title={t('traffic.behaviour.timeTitle')}>
          {/* i18n-keys: controller.marketing.traffic.behaviour.time.* */}
          <HBars
            color={chartColor(1)}
            rows={data.engagement.map(r => ({ key: r.bucket, label: ENGAGE_KEYS[r.bucket] ? t(`traffic.behaviour.time.${ENGAGE_KEYS[r.bucket]}`) : r.bucket, value: r.sessions, right: `${count(r.sessions)} · ${rateText(r.sessions, visits, 0)}` }))}
          />
        </Section>
      </WidgetArea>

      <WidgetArea area="console.marketing.traffic.behaviour.pages" kind="blocks" cols={1} outside className="space-y-5 max-md:space-y-4">
        <Section key="landing_pages" title={t('traffic.behaviour.landingPages')}>
          <Table rows={data.landing} cols={landingCols} rowKey={r => r.path} empty={t('traffic.noVisitsYet')} />
        </Section>

        <Section key="pages_viewed" title={t('traffic.behaviour.pagesViewed')}>
          <Table rows={data.pages} cols={pageCols} rowKey={r => r.path} empty={t('traffic.overview.noPageViews')} />
        </Section>

        <Section key="heatmap" title={t('traffic.behaviour.heatmap')}>
          <Heatmap cells={data.heatmap} />
        </Section>
      </WidgetArea>

      <Note>{t('traffic.behaviour.note')}</Note>
    </div>
  )
}
