import { useTranslations } from 'next-intl'
import { PipelineLoading, PipelineToolbarLoading } from '@controller/components/admin/ecom/pipeline/PipelineLoading'
import { HealthLoading, RunningNowLoading, SurfacesLoading, TenantDetailLoading } from '../../_components/detail-skeletons'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <TenantDetailLoading back={t('storeStatus.title')} section="status">
      <HealthLoading />
      <RunningNowLoading />
      <SurfacesLoading />
      <section className="space-y-3 min-w-0">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('storeStatus.timeline')}</h2>
        <div className="space-y-5 max-md:space-y-4 min-w-0">
          <PipelineToolbarLoading />
          <PipelineLoading />
        </div>
      </section>
    </TenantDetailLoading>
  )
}
