import { useTranslations } from 'next-intl'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <div className="h-full min-h-0">
      <div className="flex h-full min-h-0 overflow-hidden bg-surface-elevated" aria-busy="true" aria-label={t('support.loading')}>
        <div className="flex w-full shrink-0 flex-col border-r border-border-default lg:w-[300px] min-[1400px]:w-[340px]">
          <div className="flex h-14 items-center gap-3 border-b border-border-default px-3">
            <div className="h-9 w-9 animate-pulse rounded-full bg-border-default/60" />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-1/3 animate-pulse rounded bg-border-default/60" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-border-default/60" />
            </div>
          </div>
          <div className="space-y-2 border-b border-border-default p-3">
            <div className="h-9 animate-pulse rounded-lg bg-surface-secondary" />
            {[0, 1].map(row => (
              <div key={row} className="flex gap-1.5 pb-0.5">
                {[0, 1, 2].map(i => (
                  <div key={i} className="h-7 w-16 animate-pulse rounded-full bg-surface-secondary" />
                ))}
              </div>
            ))}
          </div>
          <div>
            {[0, 1, 2, 3, 4, 5, 6].map(i => (
              <div key={i} className="flex items-center gap-3 px-3 py-2.5">
                <div className="h-11 w-11 shrink-0 animate-pulse rounded-full bg-surface-secondary" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-3 w-1/2 animate-pulse rounded bg-surface-secondary" />
                  <div className="h-3 w-4/5 animate-pulse rounded bg-surface-secondary" />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="hidden min-w-0 flex-1 flex-col bg-surface-secondary lg:flex">
          <div className="flex h-14 items-center gap-3 border-b border-border-default bg-surface-elevated px-3">
            <div className="h-9 w-9 animate-pulse rounded-full bg-border-default/60" />
            <div className="h-3 w-40 animate-pulse rounded bg-border-default/60" />
          </div>
          <div className="space-y-3 p-4">
            <div className="h-12 w-1/2 animate-pulse rounded-2xl bg-surface-elevated" />
            <div className="ml-auto h-12 w-1/3 animate-pulse rounded-2xl bg-surface-elevated" />
            <div className="h-12 w-2/5 animate-pulse rounded-2xl bg-surface-elevated" />
          </div>
        </div>
      </div>
    </div>
  )
}
