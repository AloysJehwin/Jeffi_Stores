import { useTranslations } from 'next-intl'
import { LoadingCards, LoadingLines, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('controller.marketing')
  return (
    <PageLoading title={t('partners.title')} description={t('partners.description')}>
      <LoadingCards count={3} cols={3} height="h-24" />
      <div className="rounded-xl border border-border-default bg-surface-elevated p-4">
        <LoadingLines lines={6} />
      </div>
    </PageLoading>
  )
}
