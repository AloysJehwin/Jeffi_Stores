import { useTranslations } from 'next-intl'
import { ConsoleLoading, LinesLoading } from '../_components/Skeleton'
import { HeroLoading } from '../wallet/MoneyHero'

const box = 'rounded-2xl border border-border-default bg-surface-elevated p-6 max-md:p-4'
const h2 = 'text-sm font-semibold text-foreground-muted uppercase tracking-widest mb-4'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('billing.eyebrow')} title={t('billing.title')} description={t('billing.description')}>
      <div className="space-y-8 max-md:space-y-4">
        <HeroLoading label={t('billing.current.title')} />
        <div className={box}>
          <LinesLoading lines={3} />
          <p className="mt-4 text-sm text-foreground-secondary">
            {t.rich('billing.changePlan', { link: chunks => <span className="underline">{chunks}</span> })}
          </p>
        </div>
        <div className={box}>
          <h2 className={h2}>{t('billing.invoices.title')}</h2>
          <LinesLoading lines={3} />
        </div>
      </div>
    </ConsoleLoading>
  )
}
