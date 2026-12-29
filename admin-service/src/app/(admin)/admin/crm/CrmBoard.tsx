'use client'

import { useCallback, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Banner, PageHeader, PeriodBar, api } from '@/components/admin/kit'
import type { CrmOverviewData } from '@/lib/crm/overview'
import type { CrmInsights } from '@/lib/shared/crm-insights-shared'
import type { Period } from '@/lib/overview/period'
import { periodText } from './_lib/period'
import { insightsWindow, type CrmSnapshot } from './_board/data'
import { BoardSection } from './_board/ui'
import Hero from './_board/Hero'
import KpiBand from './_board/KpiBand'
import ActNow from './_board/ActNow'
import Watchlist from './_board/Watchlist'
import { MixCard, RevenueCard } from './_board/Growth'
import { CohortHeatmap, RfmGrid } from './_board/Retention'
import { HealthCard, TopCustomers, ValueSpread } from './_board/Value'
import { ChannelsCard, GeographyCard, SignupsCard } from './_board/Acquisition'
import { B2bCard, IntentCard, ReachCard, ServiceCard, hasB2b } from './_board/Engagement'
import { ActivityCard, SegmentsCard } from './_board/People'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

/** The CRM board: one period drives the overview; insight cards follow the nearest fixed window. */
export default function CrmBoard({ initial, initialInsights, initialSnapshot }: { initial: CrmOverviewData; initialInsights: CrmInsights | null; initialSnapshot: CrmSnapshot }) {
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const [data, setData] = useState(initial)
  const [insights, setInsights] = useState(initialInsights)
  const [snapshot, setSnapshot] = useState(initialSnapshot)
  const [period, setPeriod] = useState<Period>(initial.period)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)
  const insightsRange = insights?.range

  const load = useCallback(
    async (p: Period, everything: boolean) => {
      const n = ++seq.current
      setBusy(true)
      setError(null)
      const w = insightsWindow(p)
      const [ov, ins, snap] = await Promise.all([
        api<CrmOverviewData>(`/api/admin/crm/overview?from=${p.from}&to=${p.to}`).catch(() => null),
        everything || w.range !== insightsRange ? api<CrmInsights>(`/api/admin/crm/insights?range=${w.range}&segment=all`).catch(() => null) : null,
        everything ? api<CrmSnapshot>('/api/admin/crm/dashboard').catch(() => null) : null,
      ])
      // A later period may have been picked while this one loaded.
      if (n !== seq.current) return
      if (ov?.ok) setData(ov.data)
      else setError(ov ? ov.data.error || t('crm.overview.failedToLoad') : t('crm.overview.networkError'))
      if (ins?.ok) setInsights(ins.data)
      if (snap?.ok) setSnapshot(snap.data)
      setBusy(false)
    },
    [insightsRange, t]
  )

  const change = (p: Period) => {
    if (p.from > p.to || (p.from === period.from && p.to === period.to)) return
    setPeriod(p)
    // History only: a router navigation would re-run the whole server page.
    const url = new URL(window.location.href)
    url.searchParams.set('from', p.from)
    url.searchParams.set('to', p.to)
    window.history.replaceState(null, '', url)
    void load(p, false)
  }

  const w = insightsWindow(period)
  // i18n-keys: admin.customers.crmBoard.window.*
  const windowName = insights ? t(`crmBoard.window.${insights.range}`) : ''
  const windowNote = insights && (!w.exact || insights.range !== w.range) ? t('crmBoard.window.note', { range: windowName }) : undefined
  const windowHint = insights ? t('crmBoard.window.covers', { range: windowName }) : undefined
  const fade = `transition-opacity duration-200 ${busy ? 'opacity-60' : ''}`

  return (
    <div className="space-y-8">
      <PageHeader
        title={t('crm.title')}
        description={t('crm.period.comparedWith', { period: periodText(data.period, locale, t), previous: periodText(data.previous, locale, t) })}
        actions={<PeriodBar tour="crm.period" value={period} onChange={change} onRefresh={() => void load(period, true)} busy={busy} />}
      />
      {error && <Banner ok={false}>{error}</Banner>}

      <div data-tour="crm.kpis" className={`space-y-3 ${fade}`}>
        <WidgetArea area="crm.board.hero" period={period} kind="blocks" cols={1}>
          <Hero data={data} />
        </WidgetArea>
        <KpiBand data={data} period={period} />
      </div>

      <BoardSection title={t('crmBoard.sections.act')} hint={t('crmBoard.sections.actHint')}>
        <WidgetArea area="crm.board.act" period={period} kind="blocks" cols={2} tour="crm.actNow" className="grid gap-3 max-md:gap-4 lg:grid-cols-5">
          <div className="min-w-0 lg:col-span-3">
            <ActNow trends={data.attention} people={insights?.attention ?? []} tasks={snapshot.tasks} period={period} />
          </div>
          <div className="min-w-0 lg:col-span-2">
            <Watchlist snapshot={snapshot} />
          </div>
        </WidgetArea>
      </BoardSection>

      <BoardSection title={t('crmBoard.sections.growth')} hint={periodText(data.period, locale, t)}>
        <div className={`space-y-3 max-md:space-y-4 ${fade}`}>
          <WidgetArea area="crm.growth" period={period} kind="blocks" cols={3} className="grid gap-3 max-md:gap-4 xl:grid-cols-3">
            <RevenueCard data={data} className="xl:col-span-2" />
            <MixCard data={data} insights={insights} windowNote={windowNote} />
          </WidgetArea>
          <WidgetArea area="crm.retention" period={period} kind="blocks" cols={2} className="grid gap-3 max-md:gap-4 lg:grid-cols-5">
            <CohortHeatmap rows={data.cohorts} className="h-full lg:col-span-3" />
            <RfmGrid cells={data.rfm} className="h-full lg:col-span-2" />
          </WidgetArea>
        </div>
      </BoardSection>

      <BoardSection title={t('crmBoard.sections.value')}>
        {/* One grid for the three cards: a rearranged area drops its own classes, so an inner column would lose its span. */}
        <WidgetArea area="crm.board.value" period={period} kind="blocks" cols={2} tour="crm.value" className={`grid gap-3 max-md:gap-4 md:grid-cols-2 xl:grid-cols-5 ${fade}`}>
          <TopCustomers rows={data.topCustomers} period={period} className="h-full md:col-span-2 xl:col-span-3 xl:row-span-2" />
          <HealthCard health={snapshot.health} factors={insights?.health ?? null} className="xl:col-span-2" />
          <ValueSpread economics={insights?.economics ?? null} className="xl:col-span-2" />
        </WidgetArea>
      </BoardSection>

      <BoardSection title={t('crmBoard.sections.sources')}>
        <WidgetArea area="crm.sources" period={period} kind="blocks" cols={3} className={`grid gap-3 max-md:gap-4 md:grid-cols-2 xl:grid-cols-3 ${fade}`}>
          <ChannelsCard rows={data.channels} />
          <SignupsCard rows={data.signupMethods} />
          {insights && <GeographyCard states={insights.geographyStates} cities={insights.geographyCities} windowNote={windowHint} />}
        </WidgetArea>
      </BoardSection>

      {insights && (
        <BoardSection title={t('crmBoard.sections.engagement')} hint={windowHint}>
          <div className={`space-y-3 max-md:space-y-4 ${fade}`}>
            <WidgetArea area="crm.board.engagement" period={period} kind="blocks" cols={3} className="grid gap-3 max-md:gap-4 md:grid-cols-2 xl:grid-cols-3">
              <ReachCard reach={insights.reach} />
              <IntentCard intent={insights.intent} searches={insights.topSearches} />
              <ServiceCard service={insights.service} lowReviews={insights.lowReviews.length} />
            </WidgetArea>
            {hasB2b(insights.b2b) && (
              <WidgetArea area="crm.board.b2b" period={period} kind="blocks" cols={1}>
                <B2bCard b2b={insights.b2b} />
              </WidgetArea>
            )}
          </div>
        </BoardSection>
      )}

      <BoardSection title={t('crmBoard.sections.segments')}>
        <WidgetArea area="crm.board.segments" period={period} kind="blocks" cols={2} tour="crm.segments" className="grid gap-3 max-md:gap-4 lg:grid-cols-5">
          <SegmentsCard segments={snapshot.segments} tags={snapshot.topTags} className="h-full lg:col-span-3" />
          <ActivityCard snapshot={snapshot} className="h-full lg:col-span-2" />
        </WidgetArea>
      </BoardSection>
    </div>
  )
}
