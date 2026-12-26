import { useTranslations } from 'next-intl'
import { LoadingFacts, LoadingSection, PageLoading, Sk } from '@/components/admin/kit/skeleton'

const card = 'rounded-xl border border-border-default bg-surface-elevated'
/** The product view page (image and pricing aside, the selling units, the collapsed detail cards) while the product loads. */
export default function ProductViewLoading({ india = true }: { india?: boolean }) {
  const t = useTranslations('admin.commerce')
  // Details and Stock & Shipping start open; the rest are collapsed headers.
  const open = [
    {
      title: t('products.view.sections.details'),
      labels: [t('products.view.fields.category'), t('products.view.fields.brand'), ...(india ? ['GST', t('products.detail.hsnCode')] : []), t('products.view.fields.slug')],
    },
    {
      title: t('products.view.sections.stockShipping'),
      labels: [
        t('products.detail.inventoryStock'),
        t('products.view.fields.stockStatus'),
        t('products.view.fields.packageType'),
        t('products.view.fields.handlingDays'),
        t('products.view.fields.shippingClass'),
      ],
    },
  ]
  const collapsed = [
    t('products.view.sections.pricingFinance'),
    t('products.view.sections.physicalCompliance'),
    t('products.view.sections.lifecycle'),
    t('products.view.sections.seoAudience'),
  ]
  return (
    <PageLoading back={t('products.page.title')} actions={3}>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 xl:grid-cols-4">
        <div className="min-w-0 space-y-4 lg:order-last">
          <Sk className={`aspect-square ${card}`} />
          <LoadingSection title={t('products.view.pricing.title')}>
            <div className="grid grid-cols-2 gap-4">
              {[india ? 'MRP' : t('products.abroad.listPrice'), t('products.view.fields.sellingPrice'), ...(india ? [t('products.view.pricing.exGst')] : [])].map(l => (
                <div key={l}>
                  <p className="mb-1 text-xs text-foreground-muted">{l}</p>
                  <Sk className="h-5 w-20" />
                </div>
              ))}
            </div>
          </LoadingSection>
        </div>
        <div className="min-w-0 space-y-4 lg:col-span-2 xl:col-span-3">
          <LoadingSection title={t('products.view.sections.sellingUnits')} lines={1} />
          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
            {open.map(s => (
              <div key={s.title} className={card}>
                <p className="px-4 py-3 text-sm font-semibold uppercase tracking-wide text-foreground sm:px-5">{s.title}</p>
                <div className="border-t border-border-default px-4 py-4 sm:px-5">
                  <LoadingFacts labels={s.labels} />
                </div>
              </div>
            ))}
            {collapsed.map(title => (
              <div key={title} className={`px-4 py-3 sm:px-5 ${card}`}>
                <p className="text-sm font-semibold uppercase tracking-wide text-foreground">{title}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </PageLoading>
  )
}
