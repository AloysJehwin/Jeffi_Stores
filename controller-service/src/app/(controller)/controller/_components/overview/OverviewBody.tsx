import { Fragment, Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { GroupLabel } from '@/components/admin/kit/stats'
import type { Period } from '@/lib/overview/period'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { PeriodBarLoading } from '../skeletons'
import OverviewPeriodBar from './OverviewPeriodBar'
import { QuickLinks } from './QuickLinks'
import { CardLoading, KpisLoading } from './skeletons'
import {
  ActivitySection,
  AiSection,
  AttentionSection,
  InfraSection,
  KpisSection,
  MessagingSection,
  RevenueStreamsSection,
  RevenueTrendSection,
  StoresSection,
  TopStoresSection,
  WalletSection,
} from './sections'

/** The period-bound sections remount on a new period (Suspense key), so each shows its skeleton while it reloads; the
 *  Fragment around each keeps its card's name in the area. */
export function OverviewBody({ period }: { period: Period }) {
  const k = `${period.from}:${period.to}`
  const t = useTranslations('controller.console')
  return (
    <>
      <QuickLinks />
      <Suspense fallback={<PeriodBarLoading />}>
        <OverviewPeriodBar />
      </Suspense>
      <Suspense key={`kpis:${k}`} fallback={<KpisLoading />}>
        <KpisSection period={period} />
      </Suspense>
      <WidgetArea area="console.overview.top" kind="blocks" cols={3} className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Fragment key="revenue_trend">
          <Suspense key={`revenue:${k}`} fallback={<CardLoading title={t('overview.cards.platformRevenue')} chart className="xl:col-span-2" />}>
            <RevenueTrendSection period={period} className="xl:col-span-2" />
          </Suspense>
        </Fragment>
        <Fragment key="attention">
          <Suspense fallback={<CardLoading title={t('overview.needsAttention')} rows={5} />}>
            <AttentionSection />
          </Suspense>
        </Fragment>
      </WidgetArea>

      <GroupLabel title={t('overview.groups.money.title')} hint={t('overview.groups.money.hint')} />
      <WidgetArea area="console.overview.money" kind="blocks" cols={3} title={t('overview.groups.money.title')} className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Fragment key="stores">
          <Suspense key={`stores:${k}`} fallback={<CardLoading title={t('overview.cards.stores')} rows={6} />}>
            <StoresSection period={period} />
          </Suspense>
        </Fragment>
        <Fragment key="revenue_streams">
          <Suspense key={`streams:${k}`} fallback={<CardLoading title={t('overview.cards.revenueByStream')} rows={6} />}>
            <RevenueStreamsSection period={period} />
          </Suspense>
        </Fragment>
        <Fragment key="wallet">
          <Suspense key={`wallet:${k}`} fallback={<CardLoading title={t('overview.cards.walletVsSpend')} chart />}>
            <WalletSection period={period} />
          </Suspense>
        </Fragment>
      </WidgetArea>

      <GroupLabel title={t('overview.groups.usage.title')} hint={t('overview.groups.usage.hint')} />
      <WidgetArea area="console.overview.usage" kind="blocks" cols={3} title={t('overview.groups.usage.title')} className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Fragment key="messages">
          <Suspense key={`messages:${k}`} fallback={<CardLoading title={t('overview.cards.messagesSent')} rows={5} />}>
            <MessagingSection period={period} />
          </Suspense>
        </Fragment>
        <Fragment key="ai">
          <Suspense key={`ai:${k}`} fallback={<CardLoading title={t('overview.cards.aiUsage')} rows={5} />}>
            <AiSection period={period} />
          </Suspense>
        </Fragment>
        <Fragment key="infrastructure">
          <Suspense fallback={<CardLoading title={t('overview.cards.infrastructure')} rows={5} />}>
            <InfraSection />
          </Suspense>
        </Fragment>
      </WidgetArea>

      <GroupLabel title={t('overview.groups.activity.title')} hint={t('overview.groups.activity.hint')} />
      <WidgetArea area="console.overview.activity" kind="blocks" cols={2} title={t('overview.groups.activity.title')} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Fragment key="recent_activity">
          <Suspense key={`activity:${k}`} fallback={<CardLoading title={t('overview.cards.recentActivity')} rows={8} />}>
            <ActivitySection period={period} />
          </Suspense>
        </Fragment>
        <Fragment key="top_stores">
          <Suspense key={`top:${k}`} fallback={<CardLoading title={t('overview.cards.topStores')} rows={5} />}>
            <TopStoresSection period={period} />
          </Suspense>
        </Fragment>
      </WidgetArea>

    </>
  )
}
