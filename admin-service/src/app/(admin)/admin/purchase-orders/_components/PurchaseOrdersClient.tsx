'use client'

import type React from 'react'
import { useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'
import { listParamNames } from '@jeffi/list-filters/client'
import { PO_ALIASES, PO_FIELDS } from '@jeffi/list-filters/fields'
import { tabHref } from '@/lib/admin/filter-url'
import { TabAction, TabActionsHost, Tabs } from '@/components/admin/kit/core'
import { ListBusy, useListNav } from '@/components/admin/kit/list-busy'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { ap } from '@/lib/shared/admin-path'
import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'
import PurchaseOrdersOverview from './PurchaseOrdersOverview'
import PurchaseOrdersTab from './PurchaseOrdersTab'

type Tab = 'overview' | 'orders' | 'drafts'

// The list's own params (from / to is also the Overview period, so it never picks the tab).
const LIST_KEYS = listParamNames(PO_FIELDS, { aliases: PO_ALIASES }).filter(k => k !== 'from' && k !== 'to')

export default function PurchaseOrdersClient() {
  const t = useTranslations('admin.commerce')
  const sp = useSearchParams()
  const { push: tabPush, pending: tabPending } = useListNav()
  // One order (or its receipt) is open: no list period, so no line kept for it on phones.
  const [oneOpen, setOneOpen] = useState(false)
  const po = sp.get('po') || undefined
  // A ?po= deep link (or a filtered link) opens the list even without ?tab.
  const listy = !!po || LIST_KEYS.some(k => sp.get(k))
  const tab: Tab =
    sp.get('tab') === 'drafts' ? 'drafts' : sp.get('tab') === 'orders' || (listy && !sp.get('tab')) ? 'orders' : 'overview'

  // Switching tabs keeps the filters (and the period).
  const go = (next: Tab) =>
    tabPush(ap(tabHref('/admin/purchase-orders', next, sp, PO_FIELDS, { aliases: PO_ALIASES })), { scroll: false })

  const tabs: { id: Tab; label: React.ReactNode }[] = [
    { id: 'overview', label: t('purchaseOrders.tabs.overview') },
    { id: 'orders', label: t('purchaseOrders.tabs.orders') },
    { id: 'drafts', label: <DraftsTabLabel type="po_new,purchase_order,po_receive" /> },
  ]

  return (
    <TabActionsHost keepLine={tab === 'orders' && !oneOpen}>
      <div className="space-y-5 max-md:space-y-4">
        <div data-tour="purchaseOrders.tabs">
        <Tabs
          tabs={tabs}
          value={tab}
          onChange={go}
          actions={
            <RequireWrite scope="inventory">
              <TabAction
                href={ap('/admin/purchase-orders/new')}
                icon={<Plus className="w-4 h-4" />}
                label={t('purchaseOrders.newOrder')}
                tour="purchaseOrders.add"
              />
            </RequireWrite>
          }
        />
        </div>
        <ListBusy nav={false} busy={tabPending}>
        {tab === 'overview' ? (
          <div data-tour="purchaseOrders.overview">
            <PurchaseOrdersOverview />
          </div>
        ) : tab === 'drafts' ? (
          <PageDrafts type="po_new,purchase_order,po_receive" />
        ) : (
          <PurchaseOrdersTab key={po} initialPO={po} onOneOpen={setOneOpen} />
        )}
        </ListBusy>
      </div>
    </TabActionsHost>
  )
}
