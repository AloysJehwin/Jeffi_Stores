import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, Sk } from '../_components/Skeleton'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('shared.serviceName.showcase')}>
      <div className="space-y-6 max-md:space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[0, 1].map(i => (
            <CardLoading key={i}>
              <Sk className="aspect-[16/10] w-full rounded-xl" />
            </CardLoading>
          ))}
        </div>
      </div>
    </ConsoleLoading>
  )
}
