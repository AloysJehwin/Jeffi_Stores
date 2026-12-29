import { useTranslations } from 'next-intl'
import { LoadingCards, LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <PageLoading title={t('nav.providers')} description={t('numbers.description')}>
      <LoadingTabs tabs={[t('searchTabs.providers.platform'), t('searchTabs.providers.overrides'), t('nav.providersNumbers')]} active={2} />
      <LoadingCards count={4} cols={2} />
    </PageLoading>
  )
}
