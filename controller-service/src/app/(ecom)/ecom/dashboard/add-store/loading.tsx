import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, Sk } from '../_components/Skeleton'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('addStore.eyebrow')}>
      <div className="space-y-4">
        <Sk className="h-2 w-full rounded-full" />
        <CardLoading />
      </div>
    </ConsoleLoading>
  )
}
