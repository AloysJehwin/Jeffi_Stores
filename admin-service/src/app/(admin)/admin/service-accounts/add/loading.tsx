import { useTranslations } from 'next-intl'
import { LoadingForm, LoadingSection, PageLoading, Sk } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.core')
  return (
    <PageLoading back={t('settings.tabs.serviceAccounts')} title={t('serviceAccounts.add.title')} description={t('serviceAccounts.add.description')}>
      <LoadingForm sections={[{ title: t('serviceAccounts.add.details'), fields: [t('serviceAccounts.add.name')], cols: 1 }]} footer={false} />
      <LoadingSection title={t('serviceAccounts.columns.scopes')}>
        <div className="space-y-3">
          <Sk className="h-control w-full rounded-lg" />
          {Array.from({ length: 6 }).map((_, i) => (
            <Sk key={i} className="h-14 w-full rounded-xl" />
          ))}
        </div>
      </LoadingSection>
    </PageLoading>
  )
}
