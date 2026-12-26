'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import { ListBusy, PageHeader, useListNav } from '@/components/admin/kit'
import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'
import { ap } from '@/lib/shared/admin-path'
import { isEuropeanStore } from '@/lib/legals/europe'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import DocumentAddonsManager from '@/components/admin/line-items/DocumentAddonsManager'
import type { OverviewTab } from '@/lib/overviews/sales-documents'
import CashSaleClient, { type View } from './CashSaleClient'
import CashSaleOverview from './_components/CashSaleOverview'
import HeldBills from './_components/HeldBills'

// The POS opens on the sale screen; Overview is the second tab.

export default function CashSaleTabs({ canWrite = true }: { canWrite?: boolean }) {
  const t = useTranslations('admin.commerce')
  const sp = useSearchParams()
  const { replace: tabReplace, pending: tabPending } = useListNav()
  const param = sp.get('tab')
  const tab: OverviewTab | 'addons' = param === 'overview' || param === 'drafts' || param === 'addons' ? param : 'list'
  const [view, setView] = useState<View>('list')
  const editing = tab === 'list' && view !== 'list'
  const europe = isEuropeanStore(useStoreConfig().region?.country)

  const go = (next: OverviewTab | 'addons') => {
    const p = new URLSearchParams(sp.toString())
    p.set('tab', next)
    tabReplace(ap(`/admin/cash-sale?${p}`), { scroll: false })
  }

  return (
    <TabActionsHost>
      <div className="space-y-5 max-md:space-y-4">
        {!editing && (
          <>
            <PageHeader title={t('cashSale.title')} description={t('cashSale.description')} />
            <Tabs
              tabs={[
                { id: 'list', label: t('cashSale.title') },
                { id: 'drafts', label: <DraftsTabLabel type="cash_sale" label={t('cashSale.tabs.held')} /> },
                { id: 'overview', label: t('cashSale.tabs.overview') },
                { id: 'addons', label: t('documentAddons.tab') },
              ]}
              value={tab}
              onChange={go}
            />
          </>
        )}
        {/* Some European countries require certified tills, which this is not. */}
        {europe && tab === 'list' && view === 'new' && <p className="text-xs text-foreground-muted">{t('cashSale.tillNote')}</p>}
        <ListBusy nav={false} busy={tabPending}>
        {tab === 'overview' ? (
          <CashSaleOverview />
        ) : tab === 'addons' ? (
          <DocumentAddonsManager canWrite={canWrite} />
        ) : tab === 'drafts' ? (
          <PageDrafts type="cash_sale">
            <HeldBills />
          </PageDrafts>
        ) : (
          <CashSaleClient onViewChange={setView} />
        )}
        </ListBusy>
      </div>
    </TabActionsHost>
  )
}
