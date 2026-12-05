import { useTranslations } from 'next-intl'
import { BillingDetailLoading, TenantDetailLoading } from '../../_components/detail-skeletons'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <TenantDetailLoading back={t('nav.billing')} section="billing">
      <BillingDetailLoading />
    </TenantDetailLoading>
  )
}
