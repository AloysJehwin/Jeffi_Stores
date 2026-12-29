import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, LinesLoading } from '../_components/Skeleton'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('partnerConsole.eyebrow')} title={t('partnerConsole.title')} description={t('partnerConsole.description')}>
      <div className="space-y-6 max-md:space-y-4">
        <CardLoading>
          <LinesLoading lines={4} />
        </CardLoading>
        <CardLoading />
      </div>
    </ConsoleLoading>
  )
}
