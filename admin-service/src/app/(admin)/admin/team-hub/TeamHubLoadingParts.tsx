import { Sk } from '@/components/admin/kit/skeleton'

// Overview shape: four KPIs over two cards.
export function TeamHubOverviewSkeleton() {
  return (
    <div className="space-y-3" aria-hidden>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[0, 1, 2, 3].map(i => (
          <div key={i} className="rounded-xl border border-border-default p-4 space-y-2">
            <Sk className="h-3 w-20" />
            <Sk className="h-6 w-16" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {[0, 1].map(i => (
          <div key={i} className="rounded-xl border border-border-default p-4 space-y-3">
            <Sk className="h-4 w-32" />
            <Sk className="h-3.5 w-2/3" />
            <Sk className="h-3.5 w-1/2" />
          </div>
        ))}
      </div>
    </div>
  )
}
