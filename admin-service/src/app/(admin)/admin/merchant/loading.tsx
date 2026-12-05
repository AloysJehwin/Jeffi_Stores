import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { RangeLoading } from '@/components/admin/channels/skeletons'
import { MERCHANT_TABS, MerchantTabLoading } from './_components/skeletons'

export default function Loading() {
  const t = useTranslations('admin.marketing')
  return (
    <PageLoading
      // i18n-ignore
      title="Google Merchant Center"
      description={
        <span className="inline-flex items-center gap-1.5">
          {t('merchant.tabs.account')} <Sk className="h-3.5 w-28" />
        </span>
      }
      actions={1}
    >
      <div className="space-y-4">
        {/* i18n-keys: admin.marketing.merchant.tabs.* */}
        <LoadingTabs tabs={MERCHANT_TABS.map(id => t(`merchant.tabs.${id}`))} />
        <RangeLoading />
        <MerchantTabLoading tab="overview" />
      </div>
    </PageLoading>
  )
}
