import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, LinesLoading, PillLoading } from '../_components/Skeleton'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('payouts.eyebrow')} title={t('payouts.title')} description={t('payouts.description')}>
      <div className="space-y-6 max-md:space-y-4">
        <section className="rounded-2xl border border-border-default bg-surface-elevated p-6 max-md:p-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-foreground-muted uppercase tracking-widest">{t('payouts.account')}</h2>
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
