import { useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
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
  const t = useTranslations('controller.console')
  return (
    <DashCard className={`h-full ${className}`} title={title}>
      <ErrorState bare title={t('overview.sectionError.title')} body={t('overview.sectionError.body')} />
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
  const t = await getTranslations('controller.console')
  return r ? <RevenueTrendCard revenue={r} className={className} /> : <SectionError title={t('overview.cards.platformRevenue')} className={className} />
}

export async function RevenueStreamsSection({ period }: P) {
  const r = await settle(getRevenue(period.from, period.to), 'revenue')
  const t = await getTranslations('controller.console')
  return r ? <RevenueStreamsCard revenue={r} /> : <SectionError title={t('overview.cards.revenueByStream')} />
}

export async function WalletSection({ period }: P) {
  const r = await settle(getRevenue(period.from, period.to), 'revenue')
  const t = await getTranslations('controller.console')
  return r ? <WalletFlowCard revenue={r} /> : <SectionError title={t('overview.cards.walletVsSpend')} />
}

export async function StoresSection({ period }: P) {
  const s = await settle(getStores(period.from, period.to), 'stores')
  const t = await getTranslations('controller.console')
  return s ? <StoresCard stores={s} /> : <SectionError title={t('overview.cards.stores')} />
}

export async function MessagingSection({ period }: P) {
  const u = await settle(getUsage(period.from, period.to), 'usage')
  const t = await getTranslations('controller.console')
  return u ? <MessagingCard usage={u} /> : <SectionError title={t('overview.cards.messagesSent')} />
}

export async function AiSection({ period }: P) {
  const u = await settle(getUsage(period.from, period.to), 'usage')
  const t = await getTranslations('controller.console')
  return u ? <AiCard usage={u} /> : <SectionError title={t('overview.cards.aiUsage')} />
}

export async function TopStoresSection({ period }: P) {
  const top = await settle(getTopStores(period.from, period.to), 'top stores')
  const t = await getTranslations('controller.console')
  return top ? <TopStoresCard top={top} /> : <SectionError title={t('overview.cards.topStores')} />
}

export async function AttentionSection({ className }: { className?: string }) {
  const items = await settle(getAttention(), 'attention')
  const t = await getTranslations('controller.console')
  return items ? <AttentionCard items={items} className={className} /> : <SectionError title={t('overview.needsAttention')} className={className} />
}

export async function InfraSection() {
  const i = await settle(getInfra(), 'infrastructure')
  const t = await getTranslations('controller.console')
  return i ? <InfraCard infra={i} /> : <SectionError title={t('overview.cards.infrastructure')} />
}

export async function ActivitySection({ period }: P) {
  const rows = await settle(getActivity(period.from, period.to), 'activity')
  const t = await getTranslations('controller.console')
  return rows ? <ActivityCard rows={rows} /> : <SectionError title={t('overview.cards.recentActivity')} />
}
