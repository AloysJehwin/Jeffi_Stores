import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import { AmazonAdsBodyLoading } from './_components/skeletons'

export default function Loading() {
  const t = useTranslations('admin.marketing')
  return (
    // i18n-ignore
    <PageLoading title="Amazon Ads" description={t('amazonAds.page.description')} actions={1}>
      <AmazonAdsBodyLoading />
    </PageLoading>
  )
}
