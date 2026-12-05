import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, RowsLoading } from '../_components/Skeleton'
import { ConfiguratorLoading } from '../../_compute/ConfiguratorLoading'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('compute.eyebrow')} title={t('compute.title')} description={t('compute.description')}>
      <div className="space-y-6">
        <CardLoading title={t('compute.running')}>
          <RowsLoading labels={[t('compute.row.plan'), t('compute.row.servers'), t('compute.row.billing'), t('compute.row.cost')]} />
        </CardLoading>
        <CardLoading title={t('compute.changeTitle')}>
          <ConfiguratorLoading />
        </CardLoading>
      </div>
    </ConsoleLoading>
  )
}
