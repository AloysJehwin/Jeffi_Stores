import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, LinesLoading, PillLoading } from '../_components/Skeleton'
import { cardCls } from '../_components/surface'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('payouts.eyebrow')} title={t('payouts.title')} description={t('payouts.description')}>
      <div className="space-y-6 max-md:space-y-4">
        <section data-card="" className={cardCls}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">{t('payouts.account')}</h2>
            <PillLoading className="w-24" />
          </div>
          <LinesLoading lines={2} />
        </section>
        <CardLoading title={t('payouts.recent')}>
          <LinesLoading lines={6} />
        </CardLoading>
      </div>
    </ConsoleLoading>
  )
}
