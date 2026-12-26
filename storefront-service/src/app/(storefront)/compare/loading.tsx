import { useTranslations } from 'next-intl'
import { Sk } from '@/components/admin/kit/skeleton'
import { studioSkeleton } from '@/components/visitor/skeletons/studio'

const LABEL = 'sticky start-0 z-[1] p-3 sm:p-4 text-xs font-semibold text-foreground-muted uppercase tracking-wide bg-surface-secondary align-top max-sm:break-words sm:whitespace-nowrap'
const COLS = [0, 1, 2]

export default async function Loading() {
  return (await studioSkeleton('compare', <CompareSkeleton />)) ?? <CompareSkeleton />
}

// Which spec rows appear depends on the products; Brand and Category always do.
function CompareSkeleton() {
  const t = useTranslations('storefront')
  return (
    <div className="bg-surface min-h-screen" role="status" aria-busy="true" aria-label={t('compare.page.loading')}>
      <div className="bg-surface-elevated border-b border-border-default">
        <div className="container mx-auto px-4 py-4">
          <nav className="flex items-center gap-2 text-sm">
            <span className="text-foreground-muted">{t('product.breadcrumb.home')}</span>
            <span className="text-foreground-muted">/</span>
            <span className="text-foreground-muted">{t('product.breadcrumb.products')}</span>
            <span className="text-foreground-muted">/</span>
            <span className="text-foreground font-medium">{t('compare.page.crumb')}</span>
          </nav>
        </div>
      </div>

      <div className="container mx-auto px-4 py-6 sm:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <h1 className="ui-heading text-2xl font-bold text-foreground">{t('compare.page.title')}</h1>
          <span className="inline-flex items-center gap-1.5 min-h-control md:min-h-0 px-3 py-1.5 rounded-lg border border-border-default bg-surface text-sm font-medium text-foreground-muted">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            {t('compare.addProduct')}
          </span>
        </div>

        <div className="ui-card bg-surface-elevated rounded-xl border border-border-default shadow-sm overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead>
              <tr className="border-b border-border-default">
                <th className="sticky start-0 z-[1] w-28 sm:w-44 p-3 sm:p-4 bg-surface-secondary" />
                {COLS.map(i => (
                  <th key={i} className="p-4 text-start align-top">
                    <div className="space-y-2">
                      <Sk className="w-full aspect-square max-w-[120px] mx-auto rounded-lg" />
                      <Sk className="h-4 w-full" />
                      <Sk className="h-4 w-3/4" />
                      <Sk className="h-5 w-24" />
                      <Sk className="h-5 w-20 rounded-full" />
                      <span className="block text-xs text-accent-500 font-medium">{t('compare.change')}</span>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[t('product.specs.labels.brand'), t('compare.specs.category'), '', '', '', '', ''].map((label, row) => (
                <tr
                  key={row}
                  className={`border-b border-border-default last:border-0 ${row % 2 === 0 ? 'bg-surface' : 'bg-surface-elevated'}`}
                >
                  <td className={LABEL}>{label || <Sk className="h-3 w-20" />}</td>
                  {COLS.map(i => (
                    <td key={i} className="p-4 align-top">
                      <Sk className="h-4 w-3/4" />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-6 text-center">
          <span className="text-sm text-accent-500">{t('compare.page.back')}</span>
        </div>
      </div>
    </div>
  )
}
