import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { googleAdsTabLabels, GoogleAdsRangeLoading, GoogleAdsTabLoading } from './_components/skeletons'

// The account line under the title is data, so it shimmers.
export default function Loading() {
  const t = useTranslations('admin.marketing')
  return (
    // i18n-ignore: brand name
    <PageLoading title="Google Ads" description={<Sk className="mt-1 h-3.5 w-72 max-w-full" />} actions={1}>
      <LoadingTabs tabs={googleAdsTabLabels(t)} />
      <GoogleAdsRangeLoading />
      <GoogleAdsTabLoading tab="overview" />
    </PageLoading>
  )
}
