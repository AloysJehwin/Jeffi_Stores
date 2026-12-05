import { useTranslations } from 'next-intl'
import { EcomListLoading, InstancesOverviewLoading } from '../_components/skeletons'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <EcomListLoading title={t('nav.instances')} description={t('instances.description')} listLabel={t('instances.listLabel')}>
      <InstancesOverviewLoading />
    </EcomListLoading>
  )
}
