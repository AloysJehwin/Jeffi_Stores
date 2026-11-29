import { Suspense } from 'react'
import { Section } from '@/components/admin/kit/core'
import { GroupLabel } from '@/components/admin/kit/stats'
import { PlatformApps } from '@/components/admin/setup/guide-parts'
import type { Period } from '@/lib/overview/period'
import { PeriodBarLoading } from '../skeletons'
import OverviewPeriodBar from './OverviewPeriodBar'
import { GROUPS } from './header'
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

/** The period-bound sections remount on a new period (key), so each shows its skeleton while it reloads. */
export function OverviewBody({ period }: { period: Period }) {
  const k = `${period.from}:${period.to}`
  return (
    <>
      <QuickLinks />
      <Suspense fallback={<PeriodBarLoading />}>
        <OverviewPeriodBar />
      </Suspense>
      <Suspense key={`kpis:${k}`} fallback={<KpisLoading />}>
        <KpisSection period={period} />
      </Suspense>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Suspense key={`revenue:${k}`} fallback={<CardLoading title="Platform revenue" chart className="xl:col-span-2" />}>
          <RevenueTrendSection period={period} className="xl:col-span-2" />
        </Suspense>
        <Suspense fallback={<CardLoading title="Needs attention" rows={5} />}>
          <AttentionSection />
        </Suspense>
      </div>

      <GroupLabel {...GROUPS.money} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Suspense key={`stores:${k}`} fallback={<CardLoading title="Stores" rows={6} />}>
          <StoresSection period={period} />
        </Suspense>
        <Suspense key={`streams:${k}`} fallback={<CardLoading title="Revenue by stream" rows={6} />}>
          <RevenueStreamsSection period={period} />
        </Suspense>
        <Suspense key={`wallet:${k}`} fallback={<CardLoading title="Wallet top-ups vs spend" chart />}>
          <WalletSection period={period} />
        </Suspense>
      </div>

      <GroupLabel {...GROUPS.usage} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Suspense key={`messages:${k}`} fallback={<CardLoading title="Messages sent" rows={5} />}>
          <MessagingSection period={period} />
        </Suspense>
        <Suspense key={`ai:${k}`} fallback={<CardLoading title="AI usage" rows={5} />}>
          <AiSection period={period} />
        </Suspense>
        <Suspense fallback={<CardLoading title="Infrastructure" rows={5} />}>
          <InfraSection />
        </Suspense>
      </div>

      <GroupLabel {...GROUPS.activity} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Suspense fallback={<CardLoading title="Recent activity" rows={8} />}>
          <ActivitySection />
        </Suspense>
        <Suspense key={`top:${k}`} fallback={<CardLoading title="Top stores" rows={5} />}>
          <TopStoresSection period={period} />
        </Suspense>
      </div>

      <Section title="Platform setup guide">
        <PlatformApps />
      </Section>
    </>
  )
}
