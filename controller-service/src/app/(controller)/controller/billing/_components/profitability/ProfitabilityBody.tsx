import { Fragment, Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { GroupLabel } from '@/components/admin/kit/stats'
import type { Period } from '@/lib/overview/period'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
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
 *  while it reloads; the Fragment around each keeps its card's name in the area. `tenant` is '' for all stores; one
 *  store's view opens with which store it is. */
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
      <Suspense fallback={null}>
        <OverviewPeriodBar />
      </Suspense>
      <Suspense key={`kpis:${k}`} fallback={<KpisLoading />}>
        <KpisSection {...p} />
      </Suspense>
      <WidgetArea area="console.profitability.top" kind="blocks" cols={3} className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Fragment key="flow">
          <Suspense key={`flow:${k}`} fallback={<CardLoading title={t('profitability.cards.incomeVsSpend')} chart className="xl:col-span-2" />}>
            <FlowSection {...p} className="xl:col-span-2" />
          </Suspense>
        </Fragment>
        <Fragment key="spend_mix">
          <Suspense key={`mix:${k}`} fallback={<CardLoading title={t('profitability.cards.whereMoneyGoes')} rows={5} />}>
            <SpendMixSection {...p} />
          </Suspense>
        </Fragment>
      </WidgetArea>

      <GroupLabel {...groupLabel(t, 'income')} />
      <WidgetArea area="console.profitability.income" kind="blocks" cols={2} title={groupLabel(t, 'income').title} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Fragment key="income_streams">
          <Suspense key={`streams:${k}`} fallback={<CardLoading title={t('profitability.cards.incomeByStream')} rows={6} />}>
            <IncomeStreamsSection {...p} />
          </Suspense>
        </Fragment>
        <Fragment key="wallet_cash">
          <Suspense key={`cash:${k}`} fallback={<CardLoading title={t('profitability.cards.cashGroups')} rows={4} />}>
            <WalletCashSection {...p} />
          </Suspense>
        </Fragment>
      </WidgetArea>

      <GroupLabel {...groupLabel(t, 'spend')} />
      <WidgetArea area="console.profitability.spend" kind="blocks" cols={3} title={groupLabel(t, 'spend').title} className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Fragment key="spend_lines">
          <Suspense key={`lines:${k}`} fallback={<CardLoading title={t('profitability.cards.everyExpense')} rows={8} className="xl:col-span-2" />}>
            <SpendLinesSection {...p} className="xl:col-span-2" />
          </Suspense>
        </Fragment>
        <Fragment key="ai_providers">
          <Suspense key={`providers:${k}`} fallback={<CardLoading title={t('profitability.cards.aiProviders')} rows={6} />}>
            <AiProvidersSection {...p} />
          </Suspense>
        </Fragment>
      </WidgetArea>
      <WidgetArea area="console.profitability.ai" kind="blocks" cols={3} className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Fragment key="ai_trend">
          <Suspense key={`aitrend:${k}`} fallback={<CardLoading title={t('profitability.cards.aiByProvider')} chart className="xl:col-span-2" />}>
            <AiTrendSection {...p} className="xl:col-span-2" />
          </Suspense>
        </Fragment>
        <Fragment key="ai_features">
          <Suspense key={`features:${k}`} fallback={<CardLoading title={t('profitability.cards.aiByFeature')} rows={6} />}>
            <AiFeaturesSection {...p} />
          </Suspense>
        </Fragment>
      </WidgetArea>

      {!tenant && <GroupLabel {...groupLabel(t, 'stores')} />}
      <WidgetArea area="console.profitability.stores" kind="blocks" cols={1} outside className="space-y-4">
        {!tenant && (
          <Fragment key="profit_by_store">
            <Suspense key={`stores:${k}`} fallback={<CardLoading title={t('profitability.cards.profitByStore')} rows={6} />}>
              <StoreProfitSection period={period} />
            </Suspense>
          </Fragment>
        )}
        <Fragment key="bills">
          <Suspense key={`bills:${k}`} fallback={<CardLoading title={t('profitability.cards.bills')} rows={6} />}>
            <BillsSection {...p} />
          </Suspense>
        </Fragment>
      </WidgetArea>
    </div>
  )
}
