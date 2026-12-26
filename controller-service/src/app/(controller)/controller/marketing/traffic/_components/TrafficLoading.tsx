import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'
import type { EcomTrafficTab } from '@controller/lib/marketing/ecom-traffic/types'

// Each tab's shape while its data loads: real headings and labels, shimmer where numbers go.

const Bars = ({ title }: { title: string }) => <LoadingSection title={title} lines={5} />
const Table = ({ title, columns, numeric }: { title: string; columns: string[]; numeric?: string[] }) => (
  <LoadingSection title={title}>
    <LoadingTable columns={columns} rows={5} numeric={numeric} bare />
  </LoadingSection>
)

export default function TrafficTabLoading({ tab }: { tab: EcomTrafficTab }) {
  const t = useTranslations('controller.marketing')
  const visits = t('traffic.cols.visits')
  const signups = t('traffic.cols.signups')
  const channel = t('traffic.cols.channel')
  const device = t('traffic.cols.device')
  const signupRate = t('traffic.cols.signupRate')
  const pageViews = t('traffic.cols.pageViews')
  const cameFrom = t('traffic.cols.cameFrom')

  switch (tab) {
    case 'overview':
      return (
        <div className="space-y-5 max-md:space-y-4">
          <LoadingKpis
            labels={[
              t('traffic.cols.visitors'),
              visits,
              pageViews,
              t('traffic.overview.engagedVisits'),
              t('traffic.overview.timeOnPage'),
              t('traffic.overview.pageSeen'),
              signups,
              t('traffic.cols.subscribers'),
              signupRate,
            ]}
          />
          <LoadingSection title={t('traffic.needsAttention')} lines={2} />
          <LoadingChart title={t('traffic.overview.byDay')} />
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 max-md:gap-4">
            <Bars title={t('traffic.overview.topSources')} />
            <Bars title={t('traffic.overview.topPages')} />
            <Bars title={t('traffic.overview.referrers')} />
          </div>
        </div>
      )
    case 'acquisition': {
      const firstTime = t('traffic.cols.firstTime')
      return (
        <div className="space-y-5 max-md:space-y-4">
          <LoadingKpis labels={[visits, signups, t('traffic.acquisition.tagged'), t('traffic.acquisition.paidVisits'), t('traffic.acquisition.adSignups'), t('traffic.acquisition.channels')]} />
          <Table title={t('traffic.byChannel')} columns={[channel, visits, firstTime, signupRate, signups]} numeric={[visits, firstTime, signupRate, signups]} />
          <LoadingChart title={t('traffic.acquisition.paidByDay')} />
        </div>
      )
    }
    case 'behaviour': {
      const engaged = t('traffic.cols.engaged')
      return (
        <div className="space-y-5 max-md:space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-md:gap-4">
            <Bars title={t('traffic.behaviour.scrollTitle')} />
            <Bars title={t('traffic.behaviour.timeTitle')} />
          </div>
          <Table title={t('traffic.behaviour.landingPages')} columns={[t('traffic.behaviour.cols.landingPage'), visits, engaged, signupRate, signups]} numeric={[visits, engaged, signupRate, signups]} />
        </div>
      )
    }
    case 'funnel':
      return (
        <div className="space-y-5 max-md:space-y-4">
          <LoadingKpis labels={[visits, t('traffic.funnel.signedUp'), t('traffic.funnel.startedCheckout'), t('traffic.funnel.paid'), t('traffic.funnel.leftCheckout')]} />
          <LoadingSection title={t('traffic.funnel.signupFunnel')} lines={6} />
        </div>
      )
    case 'audience':
      return (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 max-md:gap-4">
          {[device, t('traffic.audience.browser'), t('traffic.audience.os'), t('traffic.audience.newVsReturning'), t('traffic.audience.country'), t('traffic.audience.language')].map(title => (
            <Bars key={title} title={title} />
          ))}
        </div>
      )
    case 'realtime': {
      const seen = t('traffic.realtime.cols.seen')
      const lastSeen = t('traffic.realtime.cols.lastSeen')
      return (
        <div className="space-y-5 max-md:space-y-4">
          <LoadingKpis labels={[t('traffic.realtime.visitorsNow'), pageViews, signups]} />
          <LoadingChart title={t('traffic.realtime.perMinute')} height="h-24" />
          <Table title={t('traffic.realtime.visitors30')} columns={[cameFrom, device, seen, t('traffic.realtime.cols.did'), lastSeen]} numeric={[seen, lastSeen]} />
        </div>
      )
    }
  }
}
