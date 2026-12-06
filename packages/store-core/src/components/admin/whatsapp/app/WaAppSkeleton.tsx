import { useTranslations } from 'next-intl'

/** The page's loading state: the three-pane shape with shimmering rows. Plain markup so loading.tsx can use it too. */
export default function WaAppSkeleton() {
  const t = useTranslations('admin.customers')
  return (
    <div className="flex h-full min-h-0 bg-surface" aria-busy="true" aria-label={t('waApp.app.loading')}>
      <div className="flex w-full shrink-0 flex-col border-r border-border-default lg:w-[300px] min-[1400px]:w-[340px]">
        <div className="flex items-center gap-3 border-b border-border-default bg-surface-secondary px-3 py-2.5">
          <div className="h-11 w-11 animate-pulse rounded-full bg-border-default/60" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-1/2 animate-pulse rounded bg-border-default/60" />
            <div className="h-3 w-1/3 animate-pulse rounded bg-border-default/60" />
          </div>
        </div>
        <div className="space-y-1 p-3">
          <div className="mb-3 h-9 animate-pulse rounded-lg bg-surface-secondary" />
          {[0, 1, 2, 3, 4, 5, 6].map(i => (
            <div key={i} className="flex items-center gap-3 py-2">
              <div className="h-11 w-11 shrink-0 animate-pulse rounded-full bg-surface-secondary" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-3 w-1/2 animate-pulse rounded bg-surface-secondary" />
                <div className="h-3 w-4/5 animate-pulse rounded bg-surface-secondary" />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="hidden min-w-0 flex-1 bg-surface-secondary lg:block" />
    </div>
  )
}
