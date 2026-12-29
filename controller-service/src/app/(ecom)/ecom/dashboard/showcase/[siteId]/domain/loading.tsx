import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading } from '../../../_components/Skeleton'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('showcase.domain.eyebrow')}>
      <div className="space-y-6 max-md:space-y-4">
        <CardLoading />
      </div>
    </ConsoleLoading>
  )
}
