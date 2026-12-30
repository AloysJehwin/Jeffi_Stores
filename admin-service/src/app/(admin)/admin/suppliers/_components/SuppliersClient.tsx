'use client'

import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { canonicalQuery } from '@jeffi/list-filters/client'
import { Plus } from 'lucide-react'
import { TabAction, TabActionsHost, Tabs } from '@/components/admin/kit/core'
import { ListBusy, useListNav } from '@/components/admin/kit/list-busy'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { ap } from '@/lib/shared/admin-path'
import { tabHref } from '@/lib/admin/filter-url'
import { SUPPLIER_FIELDS, SUPPLIER_LIST_PRESET } from '@/lib/filters/fields/suppliers'
import SuppliersOverview from './SuppliersOverview'
import SupplierShipments from './SupplierShipments'
import SuppliersTab from './SuppliersTab'
import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'

type Tab = 'overview' | 'suppliers' | 'drafts'

export default function SuppliersClient() {
  const t = useTranslations('admin.commerce')
  const sp = useSearchParams()
  const { push: tabPush, pending: tabPending } = useListNav()
  const listQuery = canonicalQuery(sp, SUPPLIER_FIELDS, { omit: ['from', 'to'] })
  const tab: Tab = sp.get('tab') === 'drafts' ? 'drafts' : sp.get('tab') === 'suppliers' || (!sp.get('tab') && listQuery) ? 'suppliers' : 'overview'

  // Tabs keep the filters; the list opens on active suppliers unless filters came along.
  const go = (next: Tab) => {
    const href = tabHref('/admin/suppliers', next, sp, SUPPLIER_FIELDS)
    tabPush(ap(next === 'suppliers' && !listQuery ? `${href}&${SUPPLIER_LIST_PRESET}` : href), { scroll: false })
  }

  const tabs: { id: Tab; label: React.ReactNode }[] = [
    { id: 'overview', label: t('suppliers.tabs.overview') },
    { id: 'suppliers', label: t('suppliers.tabs.suppliers') },
    { id: 'drafts', label: <DraftsTabLabel type="supplier" /> },
  ]

  return (
    <TabActionsHost>
      <div className="space-y-5 max-md:space-y-4">
        <div data-tour="suppliers.tabs">
        <Tabs
          tabs={tabs}
          value={tab}
          onChange={go}
          actions={
            <RequireWrite scope="inventory">
              <TabAction href={ap('/admin/suppliers/new')} icon={<Plus className="w-4 h-4" />} label={t('suppliers.newSupplier')} tour="suppliers.add" />
            </RequireWrite>
          }
        />
        </div>
        <ListBusy nav={false} busy={tabPending}>
          {tab === 'overview' ? <div data-tour="suppliers.overview" className="space-y-4"><SupplierShipments /><SuppliersOverview /></div> : tab === 'drafts' ? <PageDrafts type="supplier" /> : <SuppliersTab />}
        </ListBusy>
      </div>
    </TabActionsHost>
  )
}
