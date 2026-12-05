import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, LinesLoading } from '../_components/Skeleton'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('delivery.eyebrow')} title={t('delivery.title')} description={t('delivery.description')}>
      <CardLoading title={t('delivery.account')}>
        <LinesLoading lines={2} />
      </CardLoading>
    </ConsoleLoading>
  )
}
