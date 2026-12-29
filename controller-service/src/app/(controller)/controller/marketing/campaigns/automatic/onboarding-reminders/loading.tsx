import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingSection, PageLoading } from '@/components/admin/kit/skeleton'

// i18n-keys: controller.marketing.campaigns.automatic.onboardingReminders.kpi.*
export default function Loading() {
  const t = useTranslations('controller.marketing')
  const p = (k: string) => t(`campaigns.automatic.onboardingReminders.${k}`)
  return (
    <PageLoading title={p('name')} description={p('kind')} back={t('campaigns.title')}>
      <LoadingSection title={p('schedule.title')} lines={3} />
      <LoadingKpis labels={['sent', 'openRate', 'clickRate', 'finishedRate', 'unsubscribed'].map(k => p(`kpi.${k}`))} />
    </PageLoading>
  )
}
