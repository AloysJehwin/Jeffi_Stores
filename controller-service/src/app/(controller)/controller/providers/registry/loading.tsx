import { useTranslations } from 'next-intl'
import { LoadingCards, LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { PROVIDER_KINDS } from '@controller/lib/provider-registry/model'

// i18n-keys: controller.console.providers.registry.kinds.*
export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <PageLoading title={t('nav.providersRegistry')} description={t('providers.registry.description')}>
      <LoadingTabs tabs={PROVIDER_KINDS.map(k => t(`providers.registry.kinds.${k}`))} />
      <LoadingCards count={6} cols={3} />
    </PageLoading>
  )
}
