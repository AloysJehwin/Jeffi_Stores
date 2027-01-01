import { useTranslations } from 'next-intl'
import { PageLoading, Sk } from '@/components/admin/kit/skeleton'

import { PICTURE } from './product-view'

const card = 'rounded-xl border border-border-default bg-surface-elevated'
/** The product view page while the product loads: the summary beside the picture, then the groups every product has and
 * its history, closed. `shelves` and `movements` as the caller may see them (the route's own loading can't tell). */
export default function ProductViewLoading({ shelves = true, movements = true }: { shelves?: boolean; movements?: boolean }) {
  const t = useTranslations('admin.commerce')
  const tCore = useTranslations('admin.core')
  const figures = [t('products.view.fields.sellingPrice'), t('products.detail.inventoryStock'), ...(shelves ? [t('products.view.overview.shelves')] : [])]
  const facts = [t('products.view.fields.category'), t('products.view.fields.brand'), t('products.view.fields.condition')]
  const groups = [
    t('products.view.sections.details'),
    t('barcodes.title'),
    t('products.view.sections.pricingFinance'),
    t('products.view.overview.shipping'),
    t('products.view.sections.physicalCompliance'),
    t('products.view.sections.seoAudience'),
    t('products.view.sections.lifecycle'),
  ]
  const history = [...(movements ? [t('stockMovements.title')] : []), tCore('changeLog.title')]
  const titles = (list: string[]) => (
    <div className={`divide-y divide-border-default ${card}`}>
      {list.map(title => (
        <p key={title} className="px-4 py-3 text-sm font-semibold uppercase tracking-wide text-foreground md:px-5">
          {title}
        </p>
      ))}
    </div>
  )
  return (
    <PageLoading back={t('products.page.title')} actions={3} states={1}>
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 xl:grid-cols-4">
          <div className={`min-w-0 p-4 md:p-5 lg:col-span-2 xl:col-span-3 ${card}`}>
            <div className={`grid grid-cols-2 gap-x-6 gap-y-4 ${shelves ? 'sm:grid-cols-3' : ''}`}>
              {figures.map((label, i) => (
                <div key={label} className={i === 2 ? 'col-span-2 sm:col-span-1' : ''}>
                  <p className="text-xs text-foreground-muted">{label}</p>
                  <Sk className="mt-1 h-7 w-24" />
                  <Sk className="mt-2 h-3 w-32 max-w-full" />
                </div>
              ))}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-border-default pt-4 lg:grid-cols-3 xl:grid-cols-4">
              {facts.map(label => (
                <div key={label}>
                  <p className="text-xs text-foreground-muted">{label}</p>
                  <Sk className="mt-1 h-4 w-20" />
                </div>
              ))}
            </div>
          </div>
          <Sk className={`${PICTURE} ${card}`} />
        </div>
        {titles(groups)}
        {titles(history)}
      </div>
    </PageLoading>
  )
}
