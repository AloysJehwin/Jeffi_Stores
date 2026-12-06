import { useTranslations } from 'next-intl'
import { LoadingTabs } from '@/components/admin/kit/skeleton'
import { TENANT_TABS } from '@controller/components/admin/ecom/EcomUI'
import { OverviewTabLoading, TenantDetailLoading } from '../../_components/detail-skeletons'

// Messaging only shows for stores that use it, so it is left out here.
// i18n-keys: controller.console.tenantDetail.tabs.*
export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <TenantDetailLoading back={t('tenantDetail.back')} section="store">
      <LoadingTabs tabs={TENANT_TABS.filter(tab => tab.key !== 'messaging').map(tab => t(`tenantDetail.tabs.${tab.key}`))} />
      <OverviewTabLoading />
    </TenantDetailLoading>
  )
}
