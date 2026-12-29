import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, Sk } from '../../_components/Skeleton'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('shared.serviceName.showcase')}>
      <div className="space-y-6 max-md:space-y-4">
        <Sk className="h-64 w-full rounded-2xl max-md:rounded-xl" />
        <CardLoading title={t('showcase.yourSite')} />
      </div>
    </ConsoleLoading>
  )
}
