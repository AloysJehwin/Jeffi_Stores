import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, FieldLoading, Sk } from '../_components/Skeleton'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('apiKeys.eyebrow')} title={t('apiKeys.title')} description={t('apiKeys.description')}>
      <div className="space-y-6 max-md:space-y-4">
        <CardLoading title={t('apiKeys.createTitle')}>
          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-4 items-end">
            <FieldLoading label={t('apiKeys.name')} />
            <Sk className="h-10 w-28 rounded-full" />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {Array.from({ length: 5 }).map((_, i) => <Sk key={i} className="h-8 w-28 rounded-full" />)}
          </div>
        </CardLoading>
        <div className="grid grid-cols-1 gap-3 max-md:gap-4 sm:grid-cols-3">
          {[0, 1, 2].map(i => <Sk key={i} className="h-24 w-full rounded-2xl max-md:rounded-xl" />)}
        </div>
        <CardLoading title={t('apiKeys.keys')}>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {[0, 1].map(i => <Sk key={i} className="h-56 w-full rounded-2xl max-md:rounded-xl" />)}
          </div>
        </CardLoading>
      </div>
    </ConsoleLoading>
  )
}
