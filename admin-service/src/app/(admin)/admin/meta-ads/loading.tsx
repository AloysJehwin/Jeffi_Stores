import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import { MetaAdsBodyLoading } from './_components/skeletons'

export default function Loading() {
  const t = useTranslations('admin.marketing')
  return (
    // i18n-ignore
    <PageLoading title="Meta Ads" description={t('metaAds.page.description')} actions={1}>
      <MetaAdsBodyLoading />
    </PageLoading>
  )
}
