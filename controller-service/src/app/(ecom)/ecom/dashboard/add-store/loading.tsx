import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading } from '../_components/Skeleton'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('addStore.eyebrow')}>
      <CardLoading />
    </ConsoleLoading>
  )
}
