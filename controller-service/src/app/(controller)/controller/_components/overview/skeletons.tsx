import { useTranslations } from 'next-intl'
import { DashCard } from '@/components/admin/dashboard'
import { Sk } from '@/components/admin/kit/skeleton'

// The Overview's loading shapes, with the real labels: loading.tsx composes them into the page, and each
// Suspense section shows its own while its loader runs.

export const KPI_LABELS = ['Platform revenue', 'MRR', 'Wallet top-ups', 'Wallet spend', 'New signups', 'Live stores', 'Messages sent', 'AI calls']

const KPI_KEY: Record<string, string> = { 'Platform revenue': 'platformRevenue', MRR: 'mrr', 'Wallet top-ups': 'walletTopups', 'Wallet spend': 'walletSpend', 'New signups': 'newSignups', 'Live stores': 'liveStores', 'Messages sent': 'messagesSent', 'AI calls': 'aiCalls' }

export function KpisLoading() {
  const t = useTranslations('controller.console')
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" aria-busy="true">
      {/* i18n-keys: controller.console.overview.kpi.* */}
      {KPI_LABELS.map(l => t(`overview.kpi.${KPI_KEY[l]}`)).map(l => (
        <DashCard key={l} className="h-full">
          <div className="flex items-end justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-medium text-foreground-muted">{l}</p>
              <Sk className="mt-2 h-7 w-24" />
              <Sk className="mt-2 h-3 w-28" />
            </div>
            <Sk className="hidden h-8 w-24 shrink-0 sm:block" />
          </div>
        </DashCard>
      ))}
    </div>
  )
}

/** A card with its real title; a chart block or list rows shimmer under it. */
export function CardLoading({ title, className = '', chart = false, rows = 4 }: { title: string; className?: string; chart?: boolean; rows?: number }) {
  return (
    <DashCard className={`h-full ${className}`} title={title}>
      <div aria-busy="true">
        {chart ? (
          <>
            <Sk className="h-9 w-40" />
            <Sk className="mt-2 h-3 w-48" />
            <Sk className="mt-4 h-44 w-full rounded-lg" />
          </>
        ) : (
          <div className="space-y-3">
            {Array.from({ length: rows }).map((_, i) => (
              <div key={i} className="flex items-center justify-between gap-3">
                <Sk className={`h-3 ${['w-2/5', 'w-1/2', 'w-1/3', 'w-3/5'][i % 4]}`} />
                <Sk className="h-4 w-12" />
              </div>
            ))}
          </div>
        )}
      </div>
    </DashCard>
  )
}
