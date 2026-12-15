import { useLocale, useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import { PageLoading, LoadingTabs, LoadingSection } from '@/components/admin/kit/skeleton'
import { CalendarGridLoading } from '@/components/admin/social/loading-parts'

export default function Loading() {
  const t = useTranslations('admin.marketing')
  const locale = useLocale()
  const month = formatDate(new Date(), locale, { month: 'long', year: 'numeric' })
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
