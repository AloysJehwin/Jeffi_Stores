import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, LinesLoading } from '../../../_components/Skeleton'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('shared.serviceName.showcase')} title={t('showcase.edit.title')}>
      <div className="space-y-6 max-md:space-y-4">
        <CardLoading>
          <LinesLoading lines={5} />
        </CardLoading>
      </div>
    </ConsoleLoading>
  )
}
