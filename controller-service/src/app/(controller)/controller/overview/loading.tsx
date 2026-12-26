import { useTranslations } from 'next-intl'
import { GroupLabel } from '@/components/admin/kit/stats'
import { PageHeader } from '@/components/admin/kit/layout'
import { PeriodBarLoading } from '../_components/skeletons'
import { HEADER_ICON } from '../_components/overview/header'
import { QuickLinks } from '../_components/overview/QuickLinks'
import { CardLoading, KpisLoading } from '../_components/overview/skeletons'

// The Overview's shape with its real labels (PageBody's padding, the real header) while the first render streams in.
export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <div className="space-y-5 max-md:space-y-4 p-4 sm:p-6" role="status" aria-busy="true" aria-label={t('overview.loading')}>
      <PageHeader title={t('nav.overview')} media={HEADER_ICON} description={t('overview.glance')} />
      <QuickLinks />
      <PeriodBarLoading />
      <KpisLoading />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <CardLoading title={t('overview.cards.platformRevenue')} chart className="xl:col-span-2" />
        <CardLoading title={t('overview.needsAttention')} rows={5} />
      </div>
      <GroupLabel title={t('overview.groups.money.title')} hint={t('overview.groups.money.hint')} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <CardLoading title={t('overview.cards.stores')} rows={6} />
        <CardLoading title={t('overview.cards.revenueByStream')} rows={6} />
        <CardLoading title={t('overview.cards.walletVsSpend')} chart />
      </div>
      <GroupLabel title={t('overview.groups.usage.title')} hint={t('overview.groups.usage.hint')} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <CardLoading title={t('overview.cards.messagesSent')} rows={5} />
        <CardLoading title={t('overview.cards.aiUsage')} rows={5} />
        <CardLoading title={t('overview.cards.infrastructure')} rows={5} />
      </div>
    </div>
  )
}
