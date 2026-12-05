import { Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { GroupLabel } from '@/components/admin/kit/stats'
import type { Period } from '@/lib/overview/period'
import { PeriodBarLoading } from '../../../_components/skeletons'
import { CardLoading } from '../../../_components/overview/skeletons'
import OverviewPeriodBar from '../../../_components/overview/OverviewPeriodBar'
import { groupLabel } from './groups'
import {
  AiFeaturesSection,
  AiProvidersSection,
  AiTrendSection,
  BillsSection,
  FlowSection,
  IncomeStreamsSection,
  KpisSection,
  SpendLinesSection,
  SpendMixSection,
  StorePickerSection,
  StoreProfitSection,
  StoreScopeSection,
  WalletCashSection,
} from './sections'
import { KpisLoading, StorePickerLoading } from './skeletons'

/** The store picker for the tab line's right side (EcomTabs `actions`). */
export function ProfitabilityStorePicker({ tenant }: { tenant: string }) {
  return (
    <Suspense fallback={<StorePickerLoading />}>
      <StorePickerSection tenant={tenant} />
    </Suspense>
  )
}

/** The period bar, then every section. They remount on a new period or store (key), so each shows its skeleton
 *  while it reloads. `tenant` is '' for all stores; one store's view opens with which store it is. */
export function ProfitabilityBody({ period, tenant }: { period: Period; tenant: string }) {
  const t = useTranslations('controller.console')
  const k = `${period.from}:${period.to}:${tenant}`
  const p = { period, tenant }
  return (
    <div className="space-y-4">
      {tenant && (
        <Suspense fallback={null}>
          <StoreScopeSection {...p} />
        </Suspense>
      )}
      <Suspense fallback={<PeriodBarLoading />}>
        <OverviewPeriodBar />
      </Suspense>
      <Suspense key={`kpis:${k}`} fallback={<KpisLoading />}>
        <KpisSection {...p} />
      </Suspense>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Suspense key={`flow:${k}`} fallback={<CardLoading title={t('profitability.cards.incomeVsSpend')} chart className="xl:col-span-2" />}>
          <FlowSection {...p} className="xl:col-span-2" />
        </Suspense>
        <Suspense key={`mix:${k}`} fallback={<CardLoading title={t('profitability.cards.whereMoneyGoes')} rows={5} />}>
          <SpendMixSection {...p} />
        </Suspense>
      </div>

      <GroupLabel {...groupLabel(t, 'income')} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Suspense key={`streams:${k}`} fallback={<CardLoading title={t('profitability.cards.incomeByStream')} rows={6} />}>
          <IncomeStreamsSection {...p} />
        </Suspense>
        <Suspense key={`cash:${k}`} fallback={<CardLoading title={t('profitability.cards.cashGroups')} rows={4} />}>
          <WalletCashSection {...p} />
        </Suspense>
      </div>

      <GroupLabel {...groupLabel(t, 'spend')} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Suspense key={`lines:${k}`} fallback={<CardLoading title={t('profitability.cards.everyExpense')} rows={8} className="xl:col-span-2" />}>
          <SpendLinesSection {...p} className="xl:col-span-2" />
        </Suspense>
        <Suspense key={`providers:${k}`} fallback={<CardLoading title={t('profitability.cards.aiProviders')} rows={6} />}>
          <AiProvidersSection {...p} />
        </Suspense>
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Suspense key={`aitrend:${k}`} fallback={<CardLoading title={t('profitability.cards.aiByProvider')} chart className="xl:col-span-2" />}>
          <AiTrendSection {...p} className="xl:col-span-2" />
        </Suspense>
        <Suspense key={`features:${k}`} fallback={<CardLoading title={t('profitability.cards.aiByFeature')} rows={6} />}>
          <AiFeaturesSection {...p} />
        </Suspense>
      </div>

      {!tenant && (
        <>
          <GroupLabel {...groupLabel(t, 'stores')} />
          <Suspense key={`stores:${k}`} fallback={<CardLoading title={t('profitability.cards.profitByStore')} rows={6} />}>
            <StoreProfitSection period={period} />
          </Suspense>
        </>
      )}
      <Suspense key={`bills:${k}`} fallback={<CardLoading title={t('profitability.cards.bills')} rows={6} />}>
        <BillsSection {...p} />
      </Suspense>
    </div>
  )
}
