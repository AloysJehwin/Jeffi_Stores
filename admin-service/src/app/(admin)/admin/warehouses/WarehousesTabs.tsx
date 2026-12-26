'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import type { FilterField } from '@jeffi/list-filters/client'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import { ListBusy, PageHeader, useListNav } from '@/components/admin/kit'
import WarehousesOverview from './WarehousesOverview'
import WarehousesClient from './WarehousesClient'
import ProductsClient from './ProductsClient'
import RoutingClient from './RoutingClient'

export type View = 'overview' | 'warehouses' | 'products' | 'routing'
const VIEWS: View[] = ['overview', 'warehouses', 'products', 'routing']

export function viewFor(sp: URLSearchParams): View {
  const v = sp.get('view') as View | null
  return v && VIEWS.includes(v) ? v : 'overview'
}

export default function WarehousesTabs({ productFields = [] }: { productFields?: FilterField[] }) {
  const t = useTranslations('admin.warehouses')
  const sp = useSearchParams()
  const { replace: tabReplace, pending: tabPending } = useListNav()
  const pathname = usePathname()
  const view = viewFor(new URLSearchParams(sp.toString()))
  const set = (v: View) => {
    const q = new URLSearchParams({ view: v })
    for (const k of ['from', 'to']) if (sp.get(k)) q.set(k, sp.get(k)!)
    tabReplace(`${pathname}?${q}`, { scroll: false })
  }
  return (
    <TabActionsHost>
      <div className="h-full flex flex-col">
        <div className="px-4 sm:px-6 pt-4 sm:pt-6 shrink-0 space-y-5 max-md:space-y-4">
          <PageHeader title={t('title')} description={t('description')} />
          <div data-tour="warehouses.tabs">
            <Tabs tabs={VIEWS.map(id => ({ id, label: t(`tabs.${id}`) }))} value={view} onChange={set} />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-4 sm:p-6" data-tour="warehouses.content">
          <ListBusy nav={false} busy={tabPending}>
          {view === 'overview' && <WarehousesOverview />}
          {view === 'warehouses' && <WarehousesClient />}
          {view === 'products' && <ProductsClient fields={productFields} />}
          {view === 'routing' && <RoutingClient />}
          </ListBusy>
        </div>
      </div>
    </TabActionsHost>
  )
}
