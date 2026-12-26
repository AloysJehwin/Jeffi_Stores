'use client'

import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { listParamNames } from '@jeffi/list-filters/client'
import { INVOICE_ALIASES, INVOICE_FIELDS } from '@jeffi/list-filters/fields'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import { ap } from '@/lib/shared/admin-path'
import { ListBusy, PageHeader, fetchJson, useListNav } from '@/components/admin/kit'
import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'
import { resolveOverviewTab, type OverviewTab } from '@/lib/overviews/sales-documents'
import DocumentAddonsManager from '@/components/admin/line-items/DocumentAddonsManager'
import InvoicesClient from './InvoicesClient'
import InvoicesOverview from './_components/InvoicesOverview'
import { useLiveRefresh } from '@/lib/client/live-refresh'

// Params the list reads; a link carrying any of them (without ?tab) opens the list. from / to is
// also the Overview period, so it never flips the tab.
const LIST_KEYS = [
  'view',
  'edit',
  'product',
  'variant',
  'page',
  'sort',
  ...listParamNames(INVOICE_FIELDS, { aliases: INVOICE_ALIASES }),
].filter(k => k !== 'from' && k !== 'to')

// storeStateCode: the store's GST state code (Indian stores), for the form's IGST to another state.
export default function InvoicesTabs({ canWrite, storeStateCode = '' }: { canWrite: boolean; storeStateCode?: string }) {
  const t = useTranslations('admin.commerce')
  const sp = useSearchParams()
  const { replace: tabReplace, pending: tabPending } = useListNav()
  const tab: OverviewTab | 'addons' = sp.get('tab') === 'addons' ? 'addons' : resolveOverviewTab(sp, LIST_KEYS)
  const editing = sp.get('view') === 'create' || sp.get('view') === 'edit'
  // Draft invoices (every one awaiting finalization, claimed or not) for the Drafts tab count.
  const [draftCount, setDraftCount] = useState<number | undefined>()
  const [liveTick, setLiveTick] = useState(0)
  useLiveRefresh(() => setLiveTick(n => n + 1))
  useEffect(() => {
    fetchJson('/api/admin/invoices/drafts')
      .then(d => setDraftCount((d.drafts || []).length))
      .catch(() => {})
  }, [tab, editing, liveTick])

  const go = (next: OverviewTab | 'addons') => {
    const p = new URLSearchParams(sp.toString())
    p.set('tab', next)
    tabReplace(ap(`/admin/invoices?${p}`), { scroll: false })
  }

  if (editing)
    return (
      <TabActionsHost>
        <InvoicesClient canWrite={canWrite} storeStateCode={storeStateCode} />
      </TabActionsHost>
    )

  return (
    <TabActionsHost>
      <div className="space-y-5 max-md:space-y-4">
        <PageHeader title={t('invoices.noun')} description={t('invoices.page.description')} />
        <div data-tour="invoices.tabs">
        <Tabs
          tabs={[
            { id: 'overview', label: t('invoices.tabs.overview') },
            { id: 'list', label: t('invoices.noun') },
            { id: 'drafts', label: <DraftsTabLabel type="invoice" count={draftCount} /> },
            { id: 'addons', label: t('documentAddons.tab') },
          ]}
          value={tab}
          onChange={go}
        />
        </div>
        <ListBusy nav={false} busy={tabPending}>
        {tab === 'overview' ? (
          <InvoicesOverview />
        ) : tab === 'addons' ? (
          <DocumentAddonsManager canWrite={canWrite} />
        ) : tab === 'drafts' ? (
          <PageDrafts type="invoice">
            <InvoicesClient canWrite={canWrite} section="drafts" storeStateCode={storeStateCode} />
          </PageDrafts>
        ) : (
          <InvoicesClient canWrite={canWrite} storeStateCode={storeStateCode} />
        )}
        </ListBusy>
      </div>
    </TabActionsHost>
  )
}
