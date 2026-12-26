'use client'

import { useTranslations } from 'next-intl'
import { ConsoleLoading, LinesLoading, Sk } from '../../_components/Skeleton'
import { HeroLoading } from '../../wallet/MoneyHero'
import { useIndiaStore } from '@controller/components/ecom/StoreRegion'

const box = 'rounded-2xl border border-border-default bg-surface-elevated p-6 max-md:p-4'
const h2 = 'text-xs font-semibold text-foreground-muted uppercase tracking-widest mb-4'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  const india = useIndiaStore()
  return (
    <ConsoleLoading eyebrow={t('billing.eyebrow')} title={t('billing.subscribe.title')} description={t('billing.subscribe.description')}>
      <div className="space-y-6 max-md:space-y-4">
        <HeroLoading label={india ? t('billing.monthlyTotal') : t('billing.monthlyTotalAbroad')} />
        <div className={box}>
          <h2 className={h2}>{t('billing.subscribe.onSubscription')}</h2>
          <LinesLoading lines={3} />
        </div>
        <div className={box}>
          <h2 className={h2}>{t('billing.subscribe.how')}</h2>
          <LinesLoading lines={4} />
        </div>
        <Sk className="h-11 max-md:h-control w-48 rounded-full" />
      </div>
    </ConsoleLoading>
  )
}
