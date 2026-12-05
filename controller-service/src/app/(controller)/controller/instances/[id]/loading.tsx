import { useTranslations } from 'next-intl'
import { InfrastructureLoading, TenantDetailLoading } from '../../_components/detail-skeletons'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <TenantDetailLoading back={t('nav.instances')} section="instance">
      <InfrastructureLoading />
    </TenantDetailLoading>
  )
}
