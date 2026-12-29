import { useTranslations } from 'next-intl'
import { LoadingCards, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <PageLoading title={t('nav.providersCentral')} description={t('providers.centralDescription')}>
      <LoadingCards count={6} cols={3} />
    </PageLoading>
  )
}
