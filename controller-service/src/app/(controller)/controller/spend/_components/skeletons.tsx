import { useTranslations } from 'next-intl'
import { DashCard } from '@/components/admin/dashboard'
import { Sk } from '@/components/admin/kit/skeleton'
import { TableSkeleton } from '@/components/admin/kit/states'
import { CardLoading } from '../../_components/overview/skeletons'

// The Spend pages' loading shapes, with the real titles.

/** The list below the period bar: headline, mix, filters, table, then the two cards under it. */
export function SpendListLoading() {
  const t = useTranslations('controller.console')
  return (
    <div className="space-y-5 max-md:space-y-4" aria-busy="true">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <DashCard className="h-full lg:min-h-[14rem]">
          <p className="text-xs font-medium uppercase tracking-wide text-foreground-muted">{t('spend.hero.label')}</p>
          <Sk className="mt-2 h-8 w-40" />
          <div className="mt-6 grid grid-cols-3 gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Sk key={i} className="h-12 w-full rounded-lg" />
            ))}
          </div>
        </DashCard>
        <CardLoading title={t('spend.cards.mix')} rows={5} />
      </div>
      <Sk className="h-[4.5rem] w-full rounded-xl" />
      <TableSkeleton rows={8} cols={6} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <CardLoading title={t('spend.cards.shared')} rows={3} className="xl:col-span-2" />
        <CardLoading title={t('spend.cards.gaps')} rows={4} />
      </div>
    </div>
  )
}

/** A store's tab below the period bar: four KPIs, the trend and split, the lines and services. */
export function StoreSpendLoading() {
  const t = useTranslations('controller.console')
  return (
    <div className="space-y-5 max-md:space-y-4" aria-busy="true">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <DashCard key={i} className="h-full">
            <Sk className="h-3 w-20" />
            <Sk className="mt-2 h-7 w-24" />
            <Sk className="mt-2 h-3 w-28" />
          </DashCard>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <CardLoading title={t('spend.cards.trend')} chart className="xl:col-span-2" />
        <CardLoading title={t('spend.cards.byCategory')} rows={5} />
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <CardLoading title={t('spend.cards.items')} rows={8} className="xl:col-span-2" />
        <CardLoading title={t('spend.cards.services')} rows={5} />
      </div>
    </div>
  )
}
