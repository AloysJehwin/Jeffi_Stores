import { useTranslations } from 'next-intl'
import { PageLoading, LoadingSection, LoadingLines, Sk } from '@/components/admin/kit/skeleton'
import { DashCard } from '@/components/admin/dashboard/DashCard'

const KPIS = ['orders', 'aov', 'customers', 'conversion']

const donut = (
  <div className="flex items-center gap-4">
    <Sk className="h-[130px] w-[130px] shrink-0 rounded-full" />
    <div className="flex-1">
      <LoadingLines lines={3} />
    </div>
  </div>
)

const heading = 'text-sm font-semibold text-foreground'

function Group({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="flex items-baseline gap-2 pt-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{title}</p>
      <p className="text-xs text-foreground-muted">{hint}</p>
    </div>
  )
}

export default function Loading() {
  const t = useTranslations('admin.core')
  // i18n-keys: admin.core.dashboard.kpi.*
  return (
    <PageLoading title={t('dashboard.title')} description={t('dashboard.subtitle', { range: t('dashboard.rangeNames.month').toLowerCase() })} actions={1}>
      <div className="space-y-6 max-md:space-y-4">
        <div className="rounded-xl border border-border-default bg-surface-elevated p-2">
          <div className="grid grid-cols-4 gap-1 sm:grid-cols-6 lg:grid-cols-8">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className={`min-h-[88px] flex-col items-center justify-center gap-2 py-3 ${i > 3 ? 'hidden sm:flex' : 'flex'}`}>
                <Sk className="h-9 w-9 rounded-lg" />
                <Sk className="h-3 w-14" />
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {KPIS.map(id => (
              <DashCard key={id}>
                <p className="text-xs font-medium text-foreground-muted">{t(`dashboard.kpi.${id}`)}</p>
                <Sk className="mt-1 h-8 w-24" />
                <Sk className="mt-1 h-4 w-28 max-w-full" />
              </DashCard>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 px-1">
            {['w-40', 'w-32', 'w-48'].map(w => (
              <Sk key={w} className={`h-4 ${w}`} />
            ))}
          </div>
        </div>
        <section className="space-y-3">
          <h2 className={heading}>{t('dashboard.revenue.title')}</h2>
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
            <DashCard className="xl:col-span-2" title={t('dashboard.revenue.title')}>
              <Sk className="h-56 w-full rounded-lg" />
            </DashCard>
            <DashCard title={t('dashboard.flow.title')} hint={t('dashboard.flow.hint')}>
              <Sk className="h-56 w-full rounded-lg" />
            </DashCard>
          </div>
        </section>
        <section className="space-y-3">
          <h2 className={heading}>{t('dashboard.fulfilment.title')}</h2>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <DashCard title={t('dashboard.fulfilment.week')} hint={t('dashboard.fulfilment.weekHint')}>
              <Sk className="h-44 w-full rounded-lg" />
            </DashCard>
            <DashCard title={t('dashboard.fulfilment.shipped')} hint={t('dashboard.fulfilment.shippedHint')}>
              <Sk className="h-44 w-full rounded-lg" />
            </DashCard>
            <DashCard title={t('dashboard.fulfilment.health')}>
              <LoadingLines lines={5} />
            </DashCard>
          </div>
        </section>
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
          <DashCard className="xl:col-span-2" title={t('dashboard.funnel')}>
            <Sk className="h-10 w-full rounded-lg" />
          </DashCard>
          <DashCard title={t('dashboard.payment.title')}>{donut}</DashCard>
        </div>
        <Group title={t('dashboard.groups.service.title')} hint={t('dashboard.groups.service.hint')} />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:[&>*:last-child]:col-span-2 xl:grid-cols-3 xl:[&>*:last-child]:col-span-1">
          <LoadingSection title={t('dashboard.ops.speed')} lines={5} />
          <LoadingSection title={t('dashboard.ops.quality')} lines={5} />
          <LoadingSection title={t('dashboard.ops.service')} lines={5} />
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          <DashCard title={t('dashboard.top.categories')}>
            <LoadingLines lines={5} />
          </DashCard>
          <DashCard title={t('dashboard.top.brands')}>
            <LoadingLines lines={5} />
          </DashCard>
          <DashCard title={t('dashboard.buyerMix.title')}>{donut}</DashCard>
        </div>
      </div>
    </PageLoading>
  )
}
