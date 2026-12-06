import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { PricingLoading } from './PricingLoading'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <PageLoading title={t('pricing.title')} description={t('pricing.loadingDescription')}>
      <LoadingTabs tabs={[t('pricing.tabs.server'), t('pricing.tabs.ai'), t('pricing.tabs.messaging'), t('pricing.tabs.messagePrices')]} active={0} />
      <PricingLoading />
    </PageLoading>
  )
}
