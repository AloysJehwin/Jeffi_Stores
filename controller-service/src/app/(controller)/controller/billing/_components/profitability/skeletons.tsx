import { DashCard } from '@/components/admin/dashboard'
import { GroupLabel } from '@/components/admin/kit/stats'
import { Sk } from '@/components/admin/kit/skeleton'
import { PeriodBarLoading } from '../../../_components/skeletons'
import { CardLoading } from '../../../_components/overview/skeletons'
import { GROUPS } from './groups'

// The Profitability page's loading shapes, with the real labels.

export const KPI_LABELS = ['Income', 'Spend', 'Profit', 'Margin', 'AI providers', 'Cloud', 'Messaging', 'Wallet top-ups']

export function KpisLoading() {
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" aria-busy="true">
      {KPI_LABELS.map(l => (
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
  return (
    <div className="space-y-4" aria-busy="true">
      <PeriodBarLoading />
      <KpisLoading />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <CardLoading title="Income vs spend" chart className="xl:col-span-2" />
        <CardLoading title="Where the money goes" rows={5} />
      </div>
      <GroupLabel {...GROUPS.income} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <CardLoading title="Income by stream" rows={6} />
        <CardLoading title="Cash and income groups" rows={4} />
      </div>
      <GroupLabel {...GROUPS.spend} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <CardLoading title="Every expense" rows={8} className="xl:col-span-2" />
        <CardLoading title="AI providers" rows={6} />
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <CardLoading title="AI spend by provider" chart className="xl:col-span-2" />
        <CardLoading title="AI spend by feature" rows={6} />
      </div>
      {!store && (
        <>
          <GroupLabel {...GROUPS.stores} />
          <CardLoading title="Profit by store" rows={6} />
        </>
      )}
      <CardLoading title="Bills" rows={6} />
    </div>
  )
}
