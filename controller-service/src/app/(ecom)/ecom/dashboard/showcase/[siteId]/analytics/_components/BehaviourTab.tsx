'use client'

import { useTranslations } from 'next-intl'
import { Empty, Section, Table, count, type Col } from '@/components/admin/channels/ui'
import { Heatmap, chartColor } from '@/components/admin/traffic/charts'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { GrowHBars } from './charts'
import type { ShowcaseBehaviour } from '@/lib/traffic/showcase-types'
import { Note, rateText, ratio, targetLabel } from './shared'

// The report's bucket ids, to their catalog keys.
const SCROLL_KEYS: Record<string, string> = { '0-24': 'underQuarter', '25-49': 'quarterToHalf', '50-74': 'halfToThreeQuarters', '75-99': 'most', '100': 'all' }
const ENGAGE_KEYS: Record<string, string> = { '<10s': 'under10s', '10-30s': 's10to30', '30s-1m': 's30to60', '1-3m': 'm1to3', '3-10m': 'm3to10', '10m+': 'over10m' }

type Landing = ShowcaseBehaviour['landing'][number]
type Link = ShowcaseBehaviour['links'][number]
type Page = ShowcaseBehaviour['pages'][number]

export default function BehaviourTab({ data }: { data: ShowcaseBehaviour }) {
  const t = useTranslations('controller.ecom')
  const visits = data.scroll.reduce((s, r) => s + r.sessions, 0)
  if (!visits) return <Empty msg={t('showcase.analytics.noVisitsPeriod')} />

  const visitsLabel = t('showcase.analytics.cols.visits')
  const enquiries = t('showcase.analytics.cols.enquiries')
  const noTapped = t('showcase.analytics.behaviour.noTapped')

  const linkCols: Col<Link>[] = [
    { key: 'target', label: t('showcase.analytics.behaviour.cols.kind'), render: r => targetLabel(t, r.target), sort: r => r.target },
    { key: 'label', wrap: true, label: t('showcase.analytics.behaviour.cols.whereTo'), render: r => <span className="break-all">{r.label || '-'}</span>, sort: r => r.label },
    { key: 'clicks', label: t('showcase.analytics.behaviour.cols.taps'), num: true, sort: r => r.clicks, render: r => count(r.clicks) },
    { key: 'sessions', label: visitsLabel, num: true, sort: r => r.sessions, render: r => count(r.sessions) },
  ]
  const landingCols: Col<Landing>[] = [
    { key: 'path', wrap: true, label: t('showcase.analytics.behaviour.cols.landingPage'), render: r => <span className="break-all">{r.path}</span>, sort: r => r.path },
    { key: 'sessions', label: visitsLabel, num: true, sort: r => r.sessions, render: r => count(r.sessions) },
    { key: 'engaged', label: t('showcase.analytics.cols.engaged'), num: true, sort: r => ratio(r.engaged, r.sessions) ?? -1, render: r => rateText(r.engaged, r.sessions, 0) },
    { key: 'conv', label: t('showcase.analytics.cols.contactRate'), num: true, sort: r => ratio(r.convertedSessions, r.sessions) ?? -1, render: r => rateText(r.convertedSessions, r.sessions, 1) },
    { key: 'leads', label: enquiries, num: true, sort: r => r.leads, render: r => count(r.leads) },
  ]
  const pageCols: Col<Page>[] = [
    { key: 'path', wrap: true, label: t('showcase.analytics.behaviour.cols.page'), render: r => <span className="break-all">{r.path}</span>, sort: r => r.path },
    { key: 'views', label: t('showcase.analytics.cols.views'), num: true, sort: r => r.views, render: r => count(r.views) },
    { key: 'sessions', label: visitsLabel, num: true, sort: r => r.sessions, render: r => count(r.sessions) },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="portal.showcase.analytics.behaviour.charts" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-md:gap-4">
        <Section key="scroll" title={t('showcase.analytics.behaviour.scrollTitle')}>
          {/* i18n-keys: controller.ecom.showcase.analytics.behaviour.scroll.* */}
          <GrowHBars rows={data.scroll.map(r => ({ key: r.bucket, label: SCROLL_KEYS[r.bucket] ? t(`showcase.analytics.behaviour.scroll.${SCROLL_KEYS[r.bucket]}`) : r.bucket, value: r.sessions, right: `${count(r.sessions)} · ${rateText(r.sessions, visits, 0)}` }))} />
        </Section>
        <Section key="time" title={t('showcase.analytics.behaviour.timeTitle')}>
          {/* i18n-keys: controller.ecom.showcase.analytics.behaviour.time.* */}
          <GrowHBars
            color={chartColor(1)}
            rows={data.engagement.map(r => ({ key: r.bucket, label: ENGAGE_KEYS[r.bucket] ? t(`showcase.analytics.behaviour.time.${ENGAGE_KEYS[r.bucket]}`) : r.bucket, value: r.sessions, right: `${count(r.sessions)} · ${rateText(r.sessions, visits, 0)}` }))}
          />
        </Section>
      </WidgetArea>

      <WidgetArea area="portal.showcase.analytics.behaviour.taps" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-md:gap-4">
        <Section key="taps_by_kind" title={t('showcase.analytics.behaviour.tapsByKind')}>
          <GrowHBars
            empty={noTapped}
            color={chartColor(3)}
            rows={data.clicks.map(k => ({ key: k.target, label: targetLabel(t, k.target), value: k.clicks, right: t('showcase.analytics.behaviour.tapsRight', { taps: count(k.clicks), share: rateText(k.sessions, visits, 1) }) }))}
          />
        </Section>
        <Section key="links_tapped" title={t('showcase.analytics.behaviour.linksTapped')}>
          <Table rows={data.links} cols={linkCols} rowKey={r => `${r.target}|${r.label}`} empty={noTapped} />
        </Section>
      </WidgetArea>

      <WidgetArea area="portal.showcase.analytics.behaviour.pages" kind="blocks" cols={1} outside className="space-y-5 max-md:space-y-4">
        <Section key="landing_pages" title={t('showcase.analytics.behaviour.landingPages')}>
          <Table rows={data.landing} cols={landingCols} rowKey={r => r.path} empty={t('showcase.analytics.noVisitsYet')} />
        </Section>

        <Section key="pages_viewed" title={t('showcase.analytics.behaviour.pagesViewed')}>
          <Table rows={data.pages} cols={pageCols} rowKey={r => r.path} empty={t('showcase.analytics.behaviour.noPageViews')} />
        </Section>

        <Section key="heatmap" title={t('showcase.analytics.behaviour.heatmap')}>
          <Heatmap cells={data.heatmap} />
        </Section>
      </WidgetArea>

      <Note>{t('showcase.analytics.behaviour.note')}</Note>
    </div>
  )
}
