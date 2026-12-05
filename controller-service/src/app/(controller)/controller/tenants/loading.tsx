import { useTranslations } from 'next-intl'
import { CustomersOverviewLoading, EcomListLoading } from '../_components/skeletons'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <EcomListLoading title={t('tenants.title')} description={t('tenants.description')} listLabel={t('tenants.listLabel')}>
      <CustomersOverviewLoading />
    </EcomListLoading>
  )
}
