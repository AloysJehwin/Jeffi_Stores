import { DashCard } from '@/components/admin/dashboard'
import { ErrorState } from '@/components/admin/kit/states'
import type { Period } from '@/lib/overview/period'
import { ActivityCard, AttentionCard, TopStoresCard } from './ActivityCards'
import { getActivity, getAttention, getInfra, getRevenue, getStores, getTopStores, getUsage } from './data'
import { HeadlineKpis } from './HeadlineKpis'
import { RevenueStreamsCard, RevenueTrendCard, WalletFlowCard } from './RevenueCards'
import { InfraCard, StoresCard } from './StoresCards'
import { AiCard, MessagingCard } from './UsageCards'

// The Overview's async sections, one Suspense boundary each in the page. A failing loader turns only its own
// card into an error; the rest of the page still renders.

export async function settle<T>(p: Promise<T>, what: string): Promise<T | null> {
  try {
    return await p
  } catch (err) {
    console.error(`[controller overview] ${what} failed:`, err)
    return null
  }
}

export function SectionError({ title, className = '' }: { title: string; className?: string }) {
  return (
    <DashCard className={`h-full ${className}`} title={title}>
      <ErrorState bare title="Could not load this" body="Refresh the page to try again." />
    </DashCard>
  )
}

type P = { period: Period }

export async function KpisSection({ period }: P) {
  const [stores, revenue, usage] = await Promise.all([
    settle(getStores(period.from, period.to), 'stores'),
    settle(getRevenue(period.from, period.to), 'revenue'),
    settle(getUsage(period.from, period.to), 'usage'),
  ])
  return <HeadlineKpis stores={stores} revenue={revenue} usage={usage} />
}

export async function RevenueTrendSection({ period, className }: P & { className?: string }) {
  const r = await settle(getRevenue(period.from, period.to), 'revenue')
  return r ? <RevenueTrendCard revenue={r} className={className} /> : <SectionError title="Platform revenue" className={className} />
}

export async function RevenueStreamsSection({ period }: P) {
  const r = await settle(getRevenue(period.from, period.to), 'revenue')
  return r ? <RevenueStreamsCard revenue={r} /> : <SectionError title="Revenue by stream" />
}

export async function WalletSection({ period }: P) {
  const r = await settle(getRevenue(period.from, period.to), 'revenue')
  return r ? <WalletFlowCard revenue={r} /> : <SectionError title="Wallet top-ups vs spend" />
}

export async function StoresSection({ period }: P) {
  const s = await settle(getStores(period.from, period.to), 'stores')
  return s ? <StoresCard stores={s} /> : <SectionError title="Stores" />
}

export async function MessagingSection({ period }: P) {
  const u = await settle(getUsage(period.from, period.to), 'usage')
  return u ? <MessagingCard usage={u} /> : <SectionError title="Messages sent" />
}

export async function AiSection({ period }: P) {
  const u = await settle(getUsage(period.from, period.to), 'usage')
  return u ? <AiCard usage={u} /> : <SectionError title="AI usage" />
}

export async function TopStoresSection({ period }: P) {
  const t = await settle(getTopStores(period.from, period.to), 'top stores')
  return t ? <TopStoresCard top={t} /> : <SectionError title="Top stores" />
}

export async function AttentionSection({ className }: { className?: string }) {
  const items = await settle(getAttention(), 'attention')
  return items ? <AttentionCard items={items} className={className} /> : <SectionError title="Needs attention" className={className} />
}

export async function InfraSection() {
  const i = await settle(getInfra(), 'infrastructure')
  return i ? <InfraCard infra={i} /> : <SectionError title="Infrastructure" />
}

export async function ActivitySection() {
  const rows = await settle(getActivity(), 'activity')
  return rows ? <ActivityCard rows={rows} /> : <SectionError title="Recent activity" />
}
