import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { AMAZON_TAB_KEYS, AmazonTabLoading } from './_components/skeletons'

// i18n-keys: admin.marketing.amazon.tabs.*
export default function Loading() {
  const t = useTranslations('admin.marketing')
  return (
    // i18n-ignore
    <PageLoading title="Amazon" description={t('amazon.page.description')} actions={1}>
      <div className="space-y-4">
        <LoadingTabs tabs={AMAZON_TAB_KEYS.map(k => t(`amazon.tabs.${k}`))} />
        <AmazonTabLoading tab="overview" />
      </div>
    </PageLoading>
  )
}
