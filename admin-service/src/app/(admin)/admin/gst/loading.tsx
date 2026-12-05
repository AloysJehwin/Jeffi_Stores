import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { GstKpisSkeleton, GstTabSkeleton } from './_components/GstSkeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('gst.title')} description={t('gst.description')} actions={2}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="inline-flex h-control max-w-full items-center overflow-x-auto rounded-lg border border-border-default bg-surface-elevated p-0.5">
          {[t('gst.preset.thisMonth'), t('gst.preset.lastMonth'), t('gst.preset.thisQuarter'), t('gst.preset.custom')].map((p, i) => (
            <span key={p} className={`flex h-full shrink-0 items-center whitespace-nowrap rounded-md px-3 text-sm font-medium ${i === 0 ? 'bg-accent-500 text-white' : 'text-foreground-secondary'}`}>
              {p}
            </span>
          ))}
        </div>
        {[t('gst.from'), t('gst.to')].map(l => (
          <div key={l}>
            <p className="mb-1.5 text-xs font-medium text-foreground-secondary">{l}</p>
            <Sk className="h-control w-36 rounded-lg" />
          </div>
        ))}
        <Sk className="h-control w-32 rounded-lg" />
      </div>
      <GstKpisSkeleton />
      <LoadingTabs tabs={['GSTR-1', 'GSTR-3B', t('gst.tabs.irn'), t('gst.tabs.itc')]} />
      <GstTabSkeleton tab="gstr1" />
    </PageLoading>
  )
}
