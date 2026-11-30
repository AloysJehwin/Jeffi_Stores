import type { Period } from '@/lib/overview/period'
import { SectionError, settle } from '../../../_components/overview/sections'
import { BillsCard } from './BillsCard'
import { getBills, getIncome, getSpend, getStoreOptions, getStoreProfit } from './data'
import { IncomeStreamsCard, WalletCashCard } from './IncomeCards'
import { FlowTrendCard, ProfitKpis, SpendMixCard } from './ProfitCards'
import { AiFeaturesCard, AiProvidersCard, AiTrendCard, SpendLinesCard } from './SpendCards'
import { StoreProfitCard } from './StoreProfitCard'
import StorePicker from './StorePicker'
import { StoreScope } from './StoreScope'

// The Profitability page's async sections, one Suspense boundary each. A failing loader turns only its own card
// into an error. `tenant` is the selected store's id, or '' for all stores.

type P = { period: Period; tenant: string }

export async function StorePickerSection({ tenant }: { tenant: string }) {
  const stores = (await settle(getStoreOptions(), 'store list')) ?? []
  return <StorePicker stores={stores} selected={stores.find(s => s.id === tenant) ?? null} />
}

export async function StoreScopeSection({ period, tenant }: P) {
  const stores = await settle(getStoreOptions(), 'store list')
  return <StoreScope id={tenant} name={stores?.find(s => s.id === tenant)?.name ?? null} period={period} />
}

export async function KpisSection({ period, tenant }: P) {
  const [income, spend, stores, rows] = await Promise.all([
    settle(getIncome(period.from, period.to, tenant), 'income'),
    settle(getSpend(period.from, period.to, tenant), 'spend'),
    tenant ? settle(getStoreOptions(), 'store list') : null,
    // One store's share of the platform's overhead comes from the whole-platform split.
    tenant ? settle(getStoreProfit(period.from, period.to), 'profit by store') : null,
  ])
  return (
    <ProfitKpis
      income={income}
      spend={spend}
      storeName={stores?.find(s => s.id === tenant)?.name ?? null}
      overhead={rows?.find(r => r.id === tenant)?.overhead ?? null}
    />
  )
}

export async function FlowSection({ period, tenant, className }: P & { className?: string }) {
  const [income, spend] = await Promise.all([settle(getIncome(period.from, period.to, tenant), 'income'), settle(getSpend(period.from, period.to, tenant), 'spend')])
  return income && spend ? <FlowTrendCard income={income} spend={spend} className={className} /> : <SectionError title="Income vs spend" className={className} />
}

export async function SpendMixSection({ period, tenant }: P) {
  const s = await settle(getSpend(period.from, period.to, tenant), 'spend')
  return s ? <SpendMixCard spend={s} /> : <SectionError title="Where the money goes" />
}

export async function IncomeStreamsSection({ period, tenant }: P) {
  const i = await settle(getIncome(period.from, period.to, tenant), 'income')
  return i ? <IncomeStreamsCard income={i} /> : <SectionError title="Income by stream" />
}

export async function WalletCashSection({ period, tenant }: P) {
  const i = await settle(getIncome(period.from, period.to, tenant), 'income')
  return i ? <WalletCashCard income={i} /> : <SectionError title="Cash and income groups" />
}

export async function SpendLinesSection({ period, tenant, className }: P & { className?: string }) {
  const s = await settle(getSpend(period.from, period.to, tenant), 'spend')
  return s ? <SpendLinesCard spend={s} className={className} /> : <SectionError title="Every expense" className={className} />
}

export async function AiProvidersSection({ period, tenant }: P) {
  const s = await settle(getSpend(period.from, period.to, tenant), 'spend')
  return s ? <AiProvidersCard spend={s} /> : <SectionError title="AI providers" />
}

export async function AiTrendSection({ period, tenant, className }: P & { className?: string }) {
  const s = await settle(getSpend(period.from, period.to, tenant), 'spend')
  return s ? <AiTrendCard spend={s} className={className} /> : <SectionError title="AI spend by provider" className={className} />
}

export async function AiFeaturesSection({ period, tenant }: P) {
  const s = await settle(getSpend(period.from, period.to, tenant), 'spend')
  return s ? <AiFeaturesCard spend={s} /> : <SectionError title="AI spend by feature" />
}

export async function StoreProfitSection({ period }: { period: Period }) {
  const rows = await settle(getStoreProfit(period.from, period.to), 'profit by store')
  return rows ? <StoreProfitCard rows={rows} period={period} /> : <SectionError title="Profit by store" />
}

export async function BillsSection({ period, tenant }: P) {
  const [bills, stores] = await Promise.all([settle(getBills(period.from, period.to), 'bills'), settle(getStoreOptions(), 'store list')])
  return bills ? <BillsCard sources={bills.sources} bills={bills.bills} period={period} stores={stores ?? []} tenant={tenant} /> : <SectionError title="Bills" />
}
