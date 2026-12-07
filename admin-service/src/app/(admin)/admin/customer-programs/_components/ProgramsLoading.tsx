import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingSection, LoadingTable, Sk } from '@/components/admin/kit/skeleton'
import { SplitRow } from '@/components/admin/kit'

function Heading({ title }: { title: string }) {
  return <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{title}</h2>
}

/** The Overview tab's body while its data loads. */
export function ProgramsOverviewLoading() {
  const t = useTranslations('admin.customers')
  const redeemed = t('programs.pointsRedeemed')
  const rewarded = t('programs.rewarded')
  const signups = t('programs.signups')
  const revenue = t('programs.referredRevenue')
  const loyaltyKpis = [t('programs.overview.pointsIssued'), redeemed, t('programs.overview.pointsReversed'), t('programs.overview.liability'), t('programs.overview.activeMembers'), t('programs.overview.newMembers')]
  const earned = [t('programs.overview.earned'), t('programs.overview.redeemed'), t('programs.overview.balance')]
  const referralKpis = [t('programs.overview.invitesSent'), signups, t('programs.overview.firstOrders'), revenue, rewarded, t('programs.overview.allTimeSignups')]
  return (
    <>
      <Heading title={t('programs.tabs.loyalty')} />
      <LoadingKpis labels={loyaltyKpis} />
      <SplitRow
        wide={
          <LoadingChart title={t('programs.overview.chartTitle')} />
        }
        narrow={
          <LoadingSection title={t('programs.overview.byTier')}>
            <Sk className="mx-auto h-36 w-36 rounded-full" />
          </LoadingSection>
        }
      />
      <LoadingSection title={t('programs.overview.topEarners')}>
        <LoadingTable columns={[t('programs.customer'), t('programs.tier'), ...earned]} numeric={earned} rows={5} bare />
      </LoadingSection>
      <div className="pt-2">
        <Heading title={t('programs.tabs.referrals')} />
      </div>
      <LoadingKpis labels={referralKpis} />
      <LoadingSection title={t('programs.overview.topReferrers')}>
        <LoadingTable columns={[t('programs.referrer'), signups, rewarded, revenue]} numeric={[signups, rewarded, revenue]} rows={5} bare />
      </LoadingSection>
    </>
  )
}
