import { useTranslations } from 'next-intl'
import { LoadingCards, LoadingLines, PageLoading } from '@/components/admin/kit/skeleton'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'

export default function Loading() {
  const t = useTranslations('controller.marketing')
  return (
    <PageLoading title={t('googleAds.title')} description={t('googleAds.intro', { origin: ecomOrigin() })}>
      <LoadingCards count={2} cols={2} height="h-28" />
      <div className="rounded-xl border border-border-default bg-surface-elevated p-4">
        <LoadingLines lines={5} />
      </div>
    </PageLoading>
  )
}
