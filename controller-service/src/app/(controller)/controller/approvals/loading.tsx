import { useTranslations } from 'next-intl'
import { LoadingLines, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <PageLoading title={t('approvals.title')} description={t('approvals.description')}>
      <div className="rounded-xl border border-border-default bg-surface-elevated p-4">
        <LoadingLines lines={5} />
      </div>
    </PageLoading>
  )
}
