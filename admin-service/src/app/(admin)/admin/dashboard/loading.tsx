import { PageLoading, LoadingSection, LoadingLines, Sk } from '@/components/admin/kit/skeleton'
import { DashCard } from '@/components/admin/dashboard/DashCard'

const KPIS = ['Orders', 'Avg order value', 'Customers', 'Conversion']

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
  return (
    <PageLoading title="Store analytics" description="Revenue, orders and fulfilment · last 30 days" actions={1}>
      <div className="space-y-6">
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
            {KPIS.map(label => (
              <DashCard key={label}>
                <p className="text-xs font-medium text-foreground-muted">{label}</p>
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
          <h2 className={heading}>Revenue</h2>
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
            <DashCard className="xl:col-span-2" title="Revenue">
              <Sk className="h-56 w-full rounded-lg" />
            </DashCard>
            <DashCard title="Order flow" hint="placed to delivered">
              <Sk className="h-56 w-full rounded-lg" />
            </DashCard>
          </div>
        </section>
        <section className="space-y-3">
          <h2 className={heading}>Fulfilment</h2>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <DashCard title="Orders this week" hint="placed per day">
              <Sk className="h-44 w-full rounded-lg" />
            </DashCard>
            <DashCard title="Orders shipped" hint="last 26 weeks">
              <Sk className="h-44 w-full rounded-lg" />
            </DashCard>
            <DashCard title="Fulfilment health">
              <LoadingLines lines={5} />
            </DashCard>
          </div>
        </section>
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
          <DashCard className="xl:col-span-2" title="Order funnel">
            <Sk className="h-10 w-full rounded-lg" />
          </DashCard>
          <DashCard title="Payment split">{donut}</DashCard>
        </div>
        <Group title="Fulfilment & service" hint="how fast and how cleanly orders move" />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <LoadingSection title="Fulfilment Speed" lines={5} />
          <LoadingSection title="Order Quality" lines={5} />
          <LoadingSection title="Service & Reviews" lines={5} />
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          <DashCard title="Top categories">
            <LoadingLines lines={5} />
          </DashCard>
          <DashCard title="Top brands">
            <LoadingLines lines={5} />
          </DashCard>
          <DashCard title="Buyer mix">{donut}</DashCard>
        </div>
      </div>
    </PageLoading>
  )
}
