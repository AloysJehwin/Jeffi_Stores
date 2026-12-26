import { useTranslations } from 'next-intl'
import { LoadingTabs } from '@/components/admin/kit/skeleton'
import { SHOWCASE_TABS } from '@/lib/traffic/showcase-types'
import { ConsoleLoading } from '../../../_components/Skeleton'
import AnalyticsTabLoading from './_components/AnalyticsLoading'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('showcase.analytics.eyebrow')}>
      <div className="space-y-5 max-md:space-y-4">
        {/* i18n-keys: controller.ecom.showcase.analytics.tabs.* */}
        <LoadingTabs tabs={SHOWCASE_TABS.map(id => t(`showcase.analytics.tabs.${id}`))} period="short" />
        <AnalyticsTabLoading tab="overview" />
      </div>
    </ConsoleLoading>
  )
}
