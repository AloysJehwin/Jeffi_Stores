import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'
import type { ShowcaseTab } from '@/lib/traffic/showcase-types'

// Each tab's shape while its data loads: real headings and labels, shimmer where numbers go.

const Bars = ({ title }: { title: string }) => <LoadingSection title={title} lines={5} />
const Table = ({ title, columns, numeric }: { title: string; columns: string[]; numeric?: string[] }) => (
  <LoadingSection title={title}>
    <LoadingTable columns={columns} rows={5} numeric={numeric} bare />
  </LoadingSection>
)

export default function AnalyticsTabLoading({ tab }: { tab: ShowcaseTab }) {
  const t = useTranslations('controller.ecom')
  const visits = t('showcase.analytics.cols.visits')
  const enquiries = t('showcase.analytics.cols.enquiries')
  const channel = t('showcase.analytics.cols.channel')
  const device = t('showcase.analytics.cols.device')
  const contactRate = t('showcase.analytics.cols.contactRate')
  const contactTaps = t('showcase.analytics.cols.contactTaps')
  const pageViews = t('showcase.analytics.cols.pageViews')
  const cameFrom = t('showcase.analytics.cols.cameFrom')

  switch (tab) {
    case 'overview':
      return (
        <div className="space-y-5 max-md:space-y-4">
          <LoadingKpis
            labels={[
              t('showcase.analytics.cols.visitors'),
              visits,
              pageViews,
              t('showcase.analytics.overview.engagedVisits'),
              t('showcase.analytics.overview.timeOnPage'),
              t('showcase.analytics.overview.pageSeen'),
              enquiries,
              contactTaps,
              contactRate,
            ]}
          />
          <LoadingSection title={t('showcase.analytics.needsAttention')} lines={2} />
          <LoadingChart title={t('showcase.analytics.overview.visitsAndEnquiries')} />
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 max-md:gap-4">
            <Bars title={t('showcase.analytics.overview.topSources')} />
            <Bars title={t('showcase.analytics.overview.tapsTitle')} />
            <Bars title={t('showcase.analytics.overview.referrers')} />
          </div>
        </div>
      )
    case 'acquisition': {
      const firstTime = t('showcase.analytics.cols.firstTime')
      return (
        <div className="space-y-5 max-md:space-y-4">
          <LoadingKpis
            labels={[
              visits,
              enquiries,
              t('showcase.analytics.acquisition.tagged'),
              t('showcase.analytics.acquisition.paidVisits'),
              t('showcase.analytics.acquisition.adEnquiries'),
              t('showcase.analytics.acquisition.channels'),
            ]}
          />
          <Table title={t('showcase.analytics.byChannel')} columns={[channel, visits, firstTime, contactRate, enquiries]} numeric={[visits, firstTime, contactRate, enquiries]} />
          <LoadingChart title={t('showcase.analytics.acquisition.paidVsOrganic')} />
        </div>
      )
    }
    case 'behaviour': {
      const engaged = t('showcase.analytics.cols.engaged')
      return (
        <div className="space-y-5 max-md:space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-md:gap-4">
            <Bars title={t('showcase.analytics.behaviour.scrollTitle')} />
            <Bars title={t('showcase.analytics.behaviour.timeTitle')} />
          </div>
          <Table title={t('showcase.analytics.behaviour.landingPages')} columns={[t('showcase.analytics.behaviour.cols.landingPage'), visits, engaged, contactRate, enquiries]} numeric={[visits, engaged, contactRate, enquiries]} />
        </div>
      )
    }
    case 'funnel':
      return (
        <div className="space-y-5 max-md:space-y-4">
          <LoadingKpis
            labels={[
              visits,
              t('showcase.analytics.funnel.sentEnquiry'),
              t('showcase.analytics.funnel.tappedToContact'),
              t('showcase.analytics.funnel.startedTheForm'),
              t('showcase.analytics.funnel.leftForm'),
            ]}
          />
          <LoadingSection title={t('showcase.analytics.funnel.formFunnel')} lines={6} />
        </div>
      )
    case 'leads':
      return (
        <div className="space-y-5 max-md:space-y-4">
          <LoadingKpis labels={[enquiries, t('showcase.analytics.leads.waiting'), t('showcase.analytics.leads.formRate'), contactTaps, t('showcase.analytics.leads.matched')]} />
          <LoadingChart title={enquiries} />
          <Table
            title={t('showcase.analytics.leads.inPeriod')}
            columns={[t('showcase.analytics.cols.received'), t('showcase.analytics.cols.from'), t('showcase.analytics.cols.message'), cameFrom, device, t('showcase.analytics.cols.status')]}
          />
        </div>
      )
    case 'audience':
      return (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 max-md:gap-4">
          {[
            device,
            t('showcase.analytics.audience.browser'),
            t('showcase.analytics.audience.os'),
            t('showcase.analytics.audience.newVsReturning'),
            t('showcase.analytics.audience.country'),
            t('showcase.analytics.audience.language'),
          ].map(title => (
            <Bars key={title} title={title} />
          ))}
        </div>
      )
    case 'realtime': {
      const seen = t('showcase.analytics.realtime.cols.seen')
      const lastSeen = t('showcase.analytics.realtime.cols.lastSeen')
      return (
        <div className="space-y-5 max-md:space-y-4">
          <LoadingKpis labels={[t('showcase.analytics.realtime.visitorsNow'), pageViews, contactTaps, enquiries]} />
          <LoadingChart title={t('showcase.analytics.realtime.perMinute')} height="h-24" />
          <Table title={t('showcase.analytics.realtime.visitors30')} columns={[cameFrom, device, seen, t('showcase.analytics.realtime.cols.did'), lastSeen]} numeric={[seen, lastSeen]} />
        </div>
      )
    }
  }
}
