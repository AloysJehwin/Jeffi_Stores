import { useTranslations } from 'next-intl'
import { LoadingCards, LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <PageLoading title={t('nav.providers')} description={t('providers.description')}>
      <LoadingTabs tabs={[t('searchTabs.providers.platform'), t('searchTabs.providers.overrides'), t('nav.providersNumbers')]} />
      <LoadingCards count={6} cols={3} />
    </PageLoading>
  )
}
