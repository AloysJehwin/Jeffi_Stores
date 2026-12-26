'use client'

import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { listParamNames } from '@jeffi/list-filters/client'
import { QUOTATION_ALIASES, QUOTATION_FIELDS } from '@jeffi/list-filters/fields'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import { ap } from '@/lib/shared/admin-path'
import { ListBusy, PageHeader, useListNav } from '@/components/admin/kit'
import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'
import { resolveOverviewTab, type OverviewTab } from '@/lib/overviews/sales-documents'
import DocumentAddonsManager from '@/components/admin/line-items/DocumentAddonsManager'
import QuotationsClient from './QuotationsClient'
import QuotationsOverview from './_components/QuotationsOverview'

// Params the list reads; a link carrying any of them (without ?tab) opens the list. from / to is
// also the Overview period, so it never flips the tab.
const LIST_KEYS = [
  'view',
  'edit',
  'product',
  'variant',
  ...listParamNames(QUOTATION_FIELDS, { aliases: QUOTATION_ALIASES }),
].filter(k => k !== 'from' && k !== 'to')

export default function QuotationsTabs({ canWrite, originState = '', storeStateCode = '' }: { canWrite: boolean; originState?: string; storeStateCode?: string }) {
  const t = useTranslations('admin.commerce')
  const sp = useSearchParams()
  const { replace: tabReplace, pending: tabPending } = useListNav()
  const tab: OverviewTab | 'addons' = sp.get('tab') === 'addons' ? 'addons' : resolveOverviewTab(sp, LIST_KEYS)
  const editing = sp.get('view') === 'editor'

  const go = (next: OverviewTab | 'addons') => {
    const p = new URLSearchParams(sp.toString())
    p.set('tab', next)
    tabReplace(ap(`/admin/quotations?${p}`), { scroll: false })
  }

  // The editor renders alone, whichever tab opened it.
  if (editing)
    return (
      <TabActionsHost>
        <QuotationsClient canWrite={canWrite} section={tab === 'drafts' ? 'drafts' : 'list'} originState={originState} storeStateCode={storeStateCode} />
      </TabActionsHost>
    )

  return (
    <TabActionsHost>
      <div className="space-y-5 max-md:space-y-4">
        <PageHeader title={t('quotations.noun')} description={t('quotations.page.description')} />
        <div data-tour="quotations.tabs">
        <Tabs
          tabs={[
            { id: 'overview', label: t('quotations.tabs.overview') },
            { id: 'list', label: t('quotations.noun') },
            { id: 'drafts', label: <DraftsTabLabel type="quotation" /> },
            { id: 'addons', label: t('documentAddons.tab') },
          ]}
          value={tab}
          onChange={go}
        />
        </div>
        <ListBusy nav={false} busy={tabPending}>
        {tab === 'overview' ? (
          <QuotationsOverview />
        ) : tab === 'addons' ? (
          <DocumentAddonsManager canWrite={canWrite} />
        ) : tab === 'drafts' ? (
          <PageDrafts type="quotation">
            <QuotationsClient canWrite={canWrite} section="drafts" originState={originState} storeStateCode={storeStateCode} />
          </PageDrafts>
        ) : (
          <QuotationsClient canWrite={canWrite} originState={originState} storeStateCode={storeStateCode} />
        )}
        </ListBusy>
      </div>
    </TabActionsHost>
  )
}
