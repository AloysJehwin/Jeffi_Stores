import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingLines, LoadingSection, LoadingTabs, Sk } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <div className="space-y-5 max-md:space-y-4 p-4 sm:p-6" role="status" aria-busy="true" aria-label={t('products.analytics.loading')}>
      <header className="space-y-1.5">
        <Sk className="h-3.5 w-28" />
        <Sk className="my-1 h-7 w-56" />
        <p className="mt-0.5 text-sm text-foreground-muted">{t('products.analytics.description')}</p>
      </header>
      <LoadingTabs tabs={[t('products.page.tabOverview'), t('products.view.analytics')]} active={1} period="short" />
      <Sk className="h-3.5 w-64" />
      <LoadingKpis
        labels={[
          t('products.analytics.views'),
          t('products.analytics.cartAdds'),
          t('products.analytics.orders'),
          t('products.analytics.revenue'),
          t('products.analytics.conversion'),
        ]}
      />
      <div className="grid grid-cols-1 gap-5 max-md:gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <LoadingChart title={t('products.analytics.traffic')} />
        </div>
        <LoadingSection title={t('products.analytics.topReferrers')} lines={5} />
      </div>
      <div className="grid grid-cols-1 gap-5 max-md:gap-4 lg:grid-cols-2">
        <LoadingSection title={t('products.analytics.variantBreakdown')}>
          <LoadingLines lines={4} />
        </LoadingSection>
        <LoadingSection title={t('products.analytics.recentBuyers')}>
          <LoadingLines lines={4} />
        </LoadingSection>
      </div>
    </div>
  )
}
