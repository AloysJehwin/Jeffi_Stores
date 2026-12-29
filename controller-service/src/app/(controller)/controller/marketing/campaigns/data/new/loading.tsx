import { useTranslations } from 'next-intl'
import { LoadingForm, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('controller.marketing')
  return (
    <PageLoading title={t('campaigns.dataNew.title')} description={t('campaigns.dataNew.description')} back={t('campaigns.tabs.data')}>
      <LoadingForm
        sections={[
          { title: t('campaigns.dataNew.source'), fields: [t('campaigns.dataNew.name'), t('campaigns.dataNew.file'), t('campaigns.dataNew.consent')], cols: 1 },
          { title: t('campaigns.dataNew.mapping'), fields: [t('campaigns.dataNew.columns')], cols: 1 },
        ]}
      />
    </PageLoading>
  )
}
