import { useTranslations } from 'next-intl'
import { LinesLoading, Sk } from './_components/Skeleton'

const CARD = 'rounded-2xl border border-border-default bg-surface-elevated'

// A store's Overview and an API workspace's share this shape: the greeting band, four tiles, then cards.
export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <div role="status" aria-busy="true" aria-label={t('console.loading.generic')}>
      <div className="org-band-burgundy mb-6 max-md:mb-4 rounded-[2rem] px-5 max-md:px-4 py-7 sm:px-9 sm:py-10">
        <p className="text-xs font-semibold uppercase tracking-widest text-[var(--org-gold)]">{t('overview.eyebrow')}</p>
        <Sk className="mt-4 h-4 w-40 opacity-25" />
        <Sk className="mt-3 h-9 w-64 max-w-full opacity-25 sm:h-11" />
        <div aria-hidden className="ecom-zari mt-4 w-32" />
        <Sk className="mt-4 h-4 w-80 max-w-full opacity-25" />
        <div className="mt-6 flex gap-3">
          <Sk className="h-11 max-md:h-control w-36 !rounded-full opacity-25" />
          <Sk className="h-11 max-md:h-control w-28 !rounded-full opacity-25" />
        </div>
      </div>
      <div className="space-y-8 max-md:space-y-4">
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          {[t('overview.walletBalance'), '', '', ''].map((label, i) => (
            <div key={i} className={`${CARD} min-w-0 p-4 sm:p-5`}>
              {label ? (
                <div className="mb-2 text-xs uppercase tracking-widest text-foreground-muted">{label}</div>
              ) : (
                <div className="mb-2 flex h-4 items-center">
                  <Sk className="h-3 w-20" />
                </div>
              )}
              <Sk className="h-7 w-28 max-w-full sm:h-8" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map(i => (
            <div key={i} className={`${CARD} p-5`}>
              <LinesLoading lines={3} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
