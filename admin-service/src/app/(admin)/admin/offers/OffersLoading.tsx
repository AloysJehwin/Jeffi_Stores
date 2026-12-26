import { useTranslations } from 'next-intl'
import { LoadingForm, LoadingLines, LoadingTable, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { LoadingOverviewBody, LoadingRecentChanges, LoadingTableCard } from '../products/_components/loading-parts'

const card = 'rounded-xl border border-border-default bg-surface-elevated'

/** Offers overview body while its data loads. */
export function OffersOverviewLoading() {
  const t = useTranslations('admin.commerce')
  const products = t('offers.overview.cols.products')
  const sales = t('offers.overview.cols.sales')
  const vsPrev = t('offers.overview.cols.vsPrev')
  return (
    <LoadingOverviewBody
      kpis={[t('offers.overview.kpi.live'), t('offers.overview.kpi.endingSoon'), t('offers.overview.kpi.onOffer'), t('offers.overview.kpi.sales'), t('offers.overview.kpi.orders'), t('offers.overview.kpi.share')]}
      panel={<LoadingTableCard title={t('offers.overview.productOffers')} columns={[t('offers.overview.cols.offer'), t('offers.overview.cols.status'), t('offers.overview.cols.ends'), products, sales, vsPrev]} numeric={[products, sales, vsPrev]} section />}
    />
  )
}

/** Razorpay bank offer cards while they load. */
export function BankOffersLoading({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className={`space-y-3 p-4 ${card}`}>
          <div className="flex items-start justify-between gap-4">
            <Sk className="h-4 w-1/2" />
            <Sk className="h-5 w-16 rounded-full" />
          </div>
          <Sk className="h-3 w-2/3" />
        </div>
      ))}
    </div>
  )
}

/** The "Offers" tab table before its first rows arrive. */
export function OffersListLoading() {
  const t = useTranslations('admin.commerce')
  const products = t('offers.list.cols.products')
  return <LoadingTable columns={[t('offers.list.cols.offer'), t('offers.list.cols.link'), products, t('offers.list.cols.status')]} numeric={[products]} toolbar={0} />
}

/** Offer view / edit: details and change log beside the products in the offer. */
export function OfferDetailLoading({ footer }: { footer?: boolean }) {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading back={t('offers.title')} actions={footer ? 0 : 1}>
      <div className="grid grid-cols-1 items-start gap-6 max-md:gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
        <div
          className="admin-sticky-pane min-w-0 space-y-4 max-xl:!static max-xl:!max-h-none max-xl:!overflow-visible"
          style={footer ? ({ '--admin-sticky-offset': '10rem' } as React.CSSProperties) : undefined}
        >
          <LoadingForm footer={false} sections={[{ title: t('offers.detail.details'), fields: [t('offers.detail.titleLabel'), t('offers.detail.launchDate'), t('offers.detail.endDate')], cols: 1 }]} />
          <div className={`p-4 ${card}`}>
            <LoadingLines lines={1} />
          </div>
          <LoadingRecentChanges />
        </div>
        <div className={`min-w-0 space-y-5 max-md:space-y-4 p-4 sm:p-5 ${card}`}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('offersPicker.title')}</h2>
            <Sk className="h-3 w-20" />
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-foreground-secondary">{t('offersPicker.addSingle')}</p>
            <Sk className="h-control rounded-lg" />
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[t('offersPicker.byCategory'), t('offersPicker.byBrand')].map(l => (
              <div key={l} className="space-y-2 rounded-lg border border-border-default bg-surface-secondary/40 p-3">
                <p className="text-xs font-medium text-foreground-secondary">{l}</p>
                <Sk className="h-control-sm rounded-lg" />
                <Sk className="h-3 w-2/3" />
                <div className="flex gap-2">
                  <Sk className="h-control-sm w-24 rounded-lg" />
                  <Sk className="h-control-sm w-32 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
          <OfferChipsLoading />
        </div>
      </div>
      {footer && <LoadingForm sections={[]} />}
    </PageLoading>
  )
}

/** The assigned-product chips while they load. */
export function OfferChipsLoading() {
  return (
    <div className="flex flex-wrap gap-2 border-t border-border-default pt-4">
      {['w-28', 'w-36', 'w-24', 'w-32', 'w-40', 'w-28', 'w-20', 'w-36'].map((w, i) => (
        <Sk key={i} className={`h-6 rounded-full ${w}`} />
      ))}
    </div>
  )
}
