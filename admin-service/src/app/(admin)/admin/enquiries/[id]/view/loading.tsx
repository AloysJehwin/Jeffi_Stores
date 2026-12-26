import { useTranslations } from 'next-intl'
import { LoadingSection, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingEntitySplit, LoadingFields } from '../../../products/_components/loading-parts'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <PageLoading back={t('enquiries.title')} actions={2}>
      <LoadingEntitySplit
        main={
          <>
            <LoadingSection title={t('enquiries.detail.asked')}>
              <LoadingFields labels={[t('enquiries.col.product'), t('enquiries.detail.quantity'), t('enquiries.detail.category'), t('enquiries.detail.subject')]} />
            </LoadingSection>
            <LoadingSection title={t('enquiries.detail.yourProduct')} lines={2} />
          </>
        }
        aside={
          <>
            <LoadingSection title={t('enquiries.work.title')} lines={5} />
            <LoadingSection title={t('enquiries.col.buyer')}>
              <LoadingFields cols={1} labels={[t('enquiries.detail.name'), t('enquiries.detail.company'), t('enquiries.detail.phone'), t('enquiries.detail.email'), t('enquiries.detail.address')]} />
            </LoadingSection>
          </>
        }
      />
    </PageLoading>
  )
}
