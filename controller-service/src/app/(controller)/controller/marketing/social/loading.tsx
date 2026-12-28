import { useTranslations } from 'next-intl'
import { LoadingCards, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('controller.marketing')
  return (
    <PageLoading title={t('social.title')} description={t('social.subtitle')} actions={1}>
      <LoadingCards count={6} cols={3} />
    </PageLoading>
  )
}
