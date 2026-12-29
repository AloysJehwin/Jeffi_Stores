import { useTranslations } from 'next-intl'
import { LoadingCards, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <PageLoading title={t('nav.platformApps')} description={t('platformApps.description')}>
      <LoadingCards count={4} cols={2} />
    </PageLoading>
  )
}
