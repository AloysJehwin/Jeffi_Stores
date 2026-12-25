import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading } from '../_components/Skeleton'
import { HeroLoading } from '../wallet/MoneyHero'
import { ConfiguratorLoading } from '../../_compute/ConfiguratorLoading'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('compute.eyebrow')} title={t('compute.title')} description={t('compute.description')}>
      <div className="space-y-6 max-md:space-y-4">
        <HeroLoading label={t('compute.running')} stats={[t('compute.row.billing'), t('compute.row.cost')]} />
        <CardLoading title={t('compute.changeTitle')}>
          <ConfiguratorLoading />
        </CardLoading>
      </div>
    </ConsoleLoading>
  )
}
