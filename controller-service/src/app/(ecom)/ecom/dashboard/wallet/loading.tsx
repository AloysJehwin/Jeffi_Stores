import { Check } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, SandTableLoading, Sk } from '../_components/Skeleton'
import { fmtWhole } from '../_components/finance'
import { primaryBtn } from '../../onboard/ui'
import { topupAmounts } from '@/lib/billing/topup-amounts'
import { HeroLoading } from './MoneyHero'

const AMOUNTS = [500, 1000, 2500, 5000]

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading eyebrow={t('wallet.eyebrow')} title={t('wallet.title')} description={t('wallet.description')}>
      <div className="space-y-6 max-md:space-y-4">
        <HeroLoading label={t('wallet.balance')} stats={[t('wallet.spentToday'), t('wallet.lastTopUp')]} />
        <CardLoading title={t('wallet.topUp')}>
          <div className="space-y-5 max-md:space-y-4">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('wallet.amount')}</p>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex flex-wrap gap-2">
                  {AMOUNTS.map(a => (
                    <span key={a} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-4 py-2 max-md:py-1.5 text-sm font-semibold max-md:min-h-control ${a === 1000 ? 'ecom-sel border-transparent' : 'border-border-secondary text-foreground-secondary'}`}>
                      {a === 1000 && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                      {fmtWhole(a)}
                    </span>
                  ))}
                </div>
                <Sk className="h-[38px] w-32 rounded-xl max-md:h-11" />
              </div>
            </div>
            <div className="flex flex-col gap-3 border-t border-border-default pt-4 sm:flex-row sm:items-center sm:justify-between">
              <Sk className="h-3.5 w-72 max-w-full" />
              <span className={`${primaryBtn} w-full opacity-60 sm:w-auto`}>{t('wallet.pay', { amount: fmtWhole(topupAmounts(1000).total) })}</span>
            </div>
          </div>
        </CardLoading>
        <CardLoading title={t('wallet.activity')}>
          <div className="-mx-6 -mb-6 max-md:-mx-4 max-md:-mb-4 divide-y divide-border-default border-t border-border-default sm:hidden">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-start justify-between gap-3 px-6 max-md:px-4 py-3">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Sk className="h-3.5 w-32" />
                  <Sk className="h-3 w-44 max-w-full" />
                </div>
                <Sk className="h-3.5 w-16" />
              </div>
            ))}
          </div>
          <SandTableLoading columns={[t('wallet.col.date'), t('wallet.col.type'), t('wallet.col.note'), t('wallet.col.amount')]} rows={8} minWidth="min-w-[560px]" edge="-mx-6 -mb-6 max-md:-mx-4 max-md:-mb-4 hidden sm:block" />
        </CardLoading>
      </div>
    </ConsoleLoading>
  )
}
