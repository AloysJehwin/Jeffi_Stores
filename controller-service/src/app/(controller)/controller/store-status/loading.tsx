import { useTranslations } from 'next-intl'
import { EcomListLoading, StoreStatusOverviewLoading } from '../_components/skeletons'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <EcomListLoading title={t('storeStatus.title')} description={t('storeStatus.description')} listLabel={t('storeStatus.listLabel')}>
      <StoreStatusOverviewLoading />
    </EcomListLoading>
  )
}
