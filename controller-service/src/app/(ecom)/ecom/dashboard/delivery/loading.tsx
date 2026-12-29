import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, LinesLoading, Sk } from '../_components/Skeleton'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('delivery.eyebrow')} title={t('delivery.title')} description={t('delivery.description')}>
      <div className="space-y-6 max-md:space-y-4">
        <CardLoading title={t('delivery.account')}>
          <Sk className="mb-4 h-24 w-full rounded-2xl max-md:rounded-xl" />
          <LinesLoading lines={2} />
        </CardLoading>
        <CardLoading title={t('delivery.how.title')} />
      </div>
    </ConsoleLoading>
  )
}
