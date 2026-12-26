import { getTranslations } from 'next-intl/server'
import { getStoreFormatters } from '@/lib/i18n/store-formatters'
import { PageLoading, LoadingTabs, LoadingSection } from '@/components/admin/kit/skeleton'
import { CalendarGridLoading } from '@/components/admin/social/loading-parts'

export default async function Loading() {
  const t = await getTranslations('admin.marketing')
  // This month on the store's clock, as the calendar below it counts.
  const month = (await getStoreFormatters()).date(new Date(), { month: 'long', year: 'numeric' })
  const tabs = ['calendar', 'compose', 'recurring', 'approvals', 'inbox', 'insights', 'catalog', 'creators', 'accounts', 'library', 'alerts']
  return (
    <PageLoading
      title={t('socialPosts.page.title')}
      description={t('socialPosts.page.description')}
      actions={1}
    >
      <div className="space-y-4">
        {/* i18n-keys: admin.marketing.socialPosts.tabs.* */}
        <LoadingTabs tabs={tabs.map(id => t(`socialPosts.tabs.${id}`))} active={0} />
        <LoadingSection title={month}>
          <CalendarGridLoading />
        </LoadingSection>
      </div>
    </PageLoading>
  )
}
