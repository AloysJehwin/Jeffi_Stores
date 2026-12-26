import { useTranslations } from 'next-intl'
import { LoadingCards, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('admin.core')
  return (
    <PageLoading title={tc('nav.items.addASalesChannel')} description={t('marketplace.offers.description')}>
      <LoadingCards count={4} />
    </PageLoading>
  )
}
