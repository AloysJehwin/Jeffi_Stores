import { LoadingKpis, LoadingSection, LoadingTable, Sk } from '@/components/admin/kit/skeleton'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Stacked post or comment cards while a tab's list loads. */
export function CardsLoading({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: count }).map((_, i) => (
        <Sk key={i} className="h-20 w-full rounded-lg" />
      ))}
    </div>
  )
}

/** The month grid with its weekday headings while the month's posts load; stacked rows on phones. */
export function CalendarGridLoading() {
  return (
    <>
      <div className="md:hidden">
        <CardsLoading />
      </div>
      <div className="overflow-x-auto max-md:hidden">
        <div className="grid grid-cols-7 border-l border-t border-border-default sm:min-w-[700px]">
          {WEEKDAYS.map(w => (
            <div key={w} className="min-w-0 border-b border-r border-border-default bg-surface-secondary px-1 py-1 text-center text-xs text-foreground-muted sm:px-2 sm:text-left">
              {w}
            </div>
          ))}
          {Array.from({ length: 35 }).map((_, i) => (
            <div key={i} className="min-h-[52px] border-b border-r border-border-default p-1 sm:min-h-[92px]">
              <Sk className="h-3 w-4" />
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

/** The Insights tab body while its metrics load. */
export function InsightsLoading() {
  return (
    <>
      <LoadingKpis labels={['Posts', 'Impressions', 'Reach', 'Engagement', 'Clicks', 'Revenue']} />
      <LoadingSection title="By network">
        <LoadingTable columns={['Network', 'Posts', 'Impressions', 'Reach', 'Engagement', 'Clicks']} numeric={['Posts', 'Impressions', 'Reach', 'Engagement', 'Clicks']} rows={4} bare />
      </LoadingSection>
      <LoadingSection title="Top posts">
        <LoadingTable columns={['Post', 'Impressions', 'Engagement', 'Clicks', 'Orders', 'Revenue']} numeric={['Impressions', 'Engagement', 'Clicks', 'Orders', 'Revenue']} rows={5} bare />
      </LoadingSection>
    </>
  )
}
