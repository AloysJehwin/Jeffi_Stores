import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import DomainsSkeleton from './DomainsSkeleton'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <PageLoading title={t('nav.domains')} description={t('domains.description')}>
      <DomainsSkeleton />
    </PageLoading>
  )
}
