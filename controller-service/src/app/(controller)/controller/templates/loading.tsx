import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import TemplatesSkeleton from './TemplatesSkeleton'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <PageLoading title={t('messageTemplates.title')} description={t('messageTemplates.description')}>
      <TemplatesSkeleton />
    </PageLoading>
  )
}
