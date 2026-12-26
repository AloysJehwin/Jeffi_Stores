import { useLocale, useTranslations } from 'next-intl'
import { DashCard } from '@/components/admin/dashboard'
import { PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { istToday, periodText, presetPeriod, previousPeriod } from './_lib/period'

const KPIS = ['customers', 'signups', 'firstBuyers', 'repeatRate', 'perCustomer', 'aov', 'clv', 'risk'] as const

function Block({ title, className = '', height = 'h-40' }: { title: string; className?: string; height?: string }) {
  return (
    <DashCard title={title} className={className}>
      <Sk className={`w-full rounded-lg ${height}`} />
    </DashCard>
  )
}

function Heading({ title }: { title: string }) {
  return <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">{title}</h2>
}

export default function Loading() {
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const period = presetPeriod('30d', istToday())
  return (
    <PageLoading title={t('crm.title')} description={t('crm.period.comparedWith', { period: periodText(period, locale, t), previous: periodText(previousPeriod(period), locale, t) })} actions={2}>
      <div className="space-y-8">
        <div className="space-y-3">
          <DashCard>
            <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              <div className="space-y-3">
                <p className="text-xs font-medium text-foreground-muted">{t('crmBoard.hero.active')}</p>
                <Sk className="h-11 max-md:h-control w-32" />
                <Sk className="h-3 w-56" />
                <Sk className="mt-8 h-4 w-full rounded-full" />
                <Sk className="h-12 w-full" />
              </div>
              <Sk className="h-52 w-full rounded-lg" />
            </div>
          </DashCard>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {/* i18n-keys: admin.customers.crmBoard.kpi.* */}
            {KPIS.map(k => (
              <DashCard key={k}>
                <p className="truncate text-xs font-medium text-foreground-muted">{t(`crmBoard.kpi.${k}`)}</p>
                <Sk className="mt-2 h-7 w-20" />
                <Sk className="mt-2 h-4 w-14 rounded-full" />
              </DashCard>
            ))}
          </div>
        </div>
        <div className="space-y-3">
          <Heading title={t('crmBoard.sections.act')} />
          <div className="grid gap-3 lg:grid-cols-5">
            <Block title={t('crmBoard.attention.title')} className="lg:col-span-3" height="h-56" />
            <Block title={t('crmBoard.watch.title')} className="lg:col-span-2" height="h-56" />
          </div>
        </div>
        <div className="space-y-3">
          <Heading title={t('crmBoard.sections.growth')} />
          <div className="grid gap-3 xl:grid-cols-3">
            <Block title={t('crmBoard.growth.revenue')} className="xl:col-span-2" height="h-56" />
            <Block title={t('crmBoard.growth.mix')} height="h-56" />
          </div>
        </div>
      </div>
    </PageLoading>
  )
}
