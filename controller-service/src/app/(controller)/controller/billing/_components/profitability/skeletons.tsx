import { useTranslations } from 'next-intl'
import { DashCard } from '@/components/admin/dashboard'
import { GroupLabel } from '@/components/admin/kit/stats'
import { Sk } from '@/components/admin/kit/skeleton'
import { PeriodBarLoading } from '../../../_components/skeletons'
import { CardLoading } from '../../../_components/overview/skeletons'
import { groupLabel } from './groups'

// The Profitability page's loading shapes, with the real labels.

export const KPI_LABELS = ['Income', 'Spend', 'Profit', 'Margin', 'AI providers', 'Cloud', 'Messaging', 'Wallet top-ups']
// KPI_LABELS in the reader's language, by position.
const KPI_KEYS = ['income', 'spend', 'profit', 'margin', 'aiProviders', 'cloud', 'messaging', 'walletTopups']

// i18n-keys: controller.console.profitability.kpi.*
export function KpisLoading() {
  const t = useTranslations('controller.console')
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" aria-busy="true">
      {KPI_KEYS.map(k => t(`profitability.kpi.${k}`)).map(l => (
        <DashCard key={l} className="h-full">
          <p className="text-xs font-medium text-foreground-muted">{l}</p>
          <Sk className="mt-2 h-7 w-24" />
          <Sk className="mt-2 h-3 w-28" />
        </DashCard>
      ))}
    </div>
  )
}

export function StorePickerLoading() {
  return <Sk className="h-control w-44 rounded-lg sm:w-72" />
}

/** The whole page body while the first render streams in. */
export function ProfitabilityLoading({ store = false }: { store?: boolean }) {
  const t = useTranslations('controller.console')
  return (
    <div className="space-y-4" aria-busy="true">
      <PeriodBarLoading />
      <KpisLoading />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <CardLoading title={t('profitability.cards.incomeVsSpend')} chart className="xl:col-span-2" />
        <CardLoading title={t('profitability.cards.whereMoneyGoes')} rows={5} />
      </div>
      <GroupLabel {...groupLabel(t, 'income')} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <CardLoading title={t('profitability.cards.incomeByStream')} rows={6} />
        <CardLoading title={t('profitability.cards.cashGroups')} rows={4} />
      </div>
      <GroupLabel {...groupLabel(t, 'spend')} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <CardLoading title={t('profitability.cards.everyExpense')} rows={8} className="xl:col-span-2" />
        <CardLoading title={t('profitability.cards.aiProviders')} rows={6} />
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <CardLoading title={t('profitability.cards.aiByProvider')} chart className="xl:col-span-2" />
        <CardLoading title={t('profitability.cards.aiByFeature')} rows={6} />
      </div>
      {!store && (
        <>
          <GroupLabel {...groupLabel(t, 'stores')} />
          <CardLoading title={t('profitability.cards.profitByStore')} rows={6} />
        </>
      )}
      <CardLoading title={t('profitability.cards.bills')} rows={6} />
    </div>
  )
}
