import { useTranslations } from 'next-intl'
import { LoadingLines, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingCard, LoadingEntitySplit, LoadingFields, LoadingRecentChanges } from '../../../products/_components/loading-parts'

export default function Loading() {
  const t = useTranslations('admin.customers')
  const labels = [t('reviewForms.template'), t('reviewForms.coupon'), t('reviewForms.view.googleUrl'), t('reviewForms.submissions'), t('reviewForms.view.publicLink')]
  return (
    <PageLoading back={t('reviewForms.title')} actions={1}>
      <LoadingEntitySplit
        main={
          <LoadingCard title={t('reviewForms.view.questions')}>
            <LoadingLines lines={4} />
          </LoadingCard>
        }
        aside={
          <>
            <LoadingCard title={t('reviewForms.view.details')}>
              <LoadingFields cols={1} labels={labels} />
            </LoadingCard>
            <LoadingRecentChanges />
          </>
        }
      />
    </PageLoading>
  )
}
