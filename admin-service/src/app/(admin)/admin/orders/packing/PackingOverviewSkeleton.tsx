import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingSection, Sk } from '@/components/admin/kit/skeleton'

/** The overview's tiles; cash on delivery is India's only. */
export const packingKpis = (india: boolean) => (['toPack', 'onHold', 'packed', 'awaitingPickup', 'handedOver', 'cod'] as const).filter(k => india || k !== 'cod')

/** The packing overview body while its data loads. */
export default function PackingOverviewSkeleton({ india = true }: { india?: boolean }) {
  const t = useTranslations('admin.packing')
  return (
    <div className="space-y-3">
      <LoadingKpis labels={packingKpis(india).map(k => t(`overview.kpi.${k}`))} />
      <div className="grid gap-4 lg:grid-cols-2">
        <LoadingSection title={t('overview.waiting')} lines={4} />
        <LoadingSection title={t('overview.held')} lines={4} />
      </div>
    </div>
  )
}

/** The bench split (list card + work card) while warehouses or the route load. */
export function PackingSplitSkeleton() {
  return (
    <div className="grid gap-5 max-md:gap-4 lg:h-full lg:grid-cols-[320px_minmax(0,1fr)]" aria-hidden>
      <div className="space-y-2 rounded-xl border border-border-default bg-surface-elevated p-3">
        <Sk className="h-control w-full" />
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="space-y-2 py-2">
            <Sk className="h-3.5 w-2/3" />
            <Sk className="h-3 w-1/3" />
          </div>
        ))}
      </div>
      <div className="min-h-[28rem] rounded-xl border border-border-default bg-surface-elevated p-5 max-md:hidden">
        <Sk className="h-3 w-32" />
        <Sk className="mt-3 h-6 w-64" />
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <Sk className="h-28 rounded-lg" />
          <Sk className="h-28 rounded-lg" />
        </div>
      </div>
    </div>
  )
}
