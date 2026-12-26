'use client'

import { useState, useEffect, useRef } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { TabActionsHost, Tabs } from '@/components/admin/kit'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { financialYear, istToday } from '@/lib/overview/period'
import type { Tab } from './_components/shared'
import { OverviewTab } from './_components/OverviewTab'
import { ReceivablesTab } from './_components/ReceivablesTab'
import { PayablesTab } from './_components/PayablesTab'
import { TransactionsTab } from './_components/TransactionsTab'
import { BankTab } from './_components/BankTab'
import { PLTab } from './_components/PLTab'
import { CashflowTab } from './_components/CashflowTab'
import { CodRemittanceTab } from './_components/CodRemittanceTab'
import { MessagingTab } from './_components/MessagingTab'
import { AiCostsTab } from './_components/AiCostsTab'
import { DisputesTab } from './_components/DisputesTab'
import { RazorpaySettlementsTab } from './_components/RazorpaySettlementsTab'
import { RoutePayoutsTab } from './_components/RoutePayoutsTab'
import { MarketplaceSettlementsTab } from './_components/MarketplaceSettlementsTab'

const TABS: { key: Tab; labelKey: string }[] = [
  { key: 'overview', labelKey: 'overview' },
  { key: 'receivables', labelKey: 'receivables' },
  { key: 'payables', labelKey: 'payables' },
  { key: 'transactions', labelKey: 'transactions' },
  { key: 'bank', labelKey: 'bank' },
  { key: 'pl', labelKey: 'pl' },
  { key: 'cashflow', labelKey: 'cashflow' },
  { key: 'cod_remittance', labelKey: 'codRemittance' },
  { key: 'razorpay', labelKey: 'razorpay' },
  { key: 'marketplaces', labelKey: 'marketplaces' },
  { key: 'disputes', labelKey: 'disputes' },
  { key: 'messaging', labelKey: 'messaging' },
  { key: 'ai_costs', labelKey: 'aiCosts' },
]

// Indian rails: Indian banks' statements, COD remittances, Razorpay, marketplace payouts and Razorpay disputes.
const INDIA_ONLY_TABS: Tab[] = ['bank', 'cod_remittance', 'razorpay', 'marketplaces', 'disputes']

export default function FinancialClient({ razorpayTab }: { razorpayTab: { route: boolean; ownPending: boolean } | null }) {
  const t = useTranslations('admin.commerce')
  const searchParams = useSearchParams()
  const router = useRouter()
  const tabParam = searchParams.get('tab') as Tab | null
  const india = useStoreIsIndia()
  const allTabs: Tab[] = [
    'overview',
    'receivables',
    'payables',
    'transactions',
    'bank',
    'pl',
    'cashflow',
    'cod_remittance',
    ...(razorpayTab ? (['razorpay'] as Tab[]) : []),
    'marketplaces',
    'disputes',
    'messaging',
    'ai_costs',
  ]
  // An address naming a hidden tab opens the overview.
  const validTabs = india ? allTabs : allTabs.filter(k => !INDIA_ONLY_TABS.includes(k))
  const [tab, setTab] = useState<Tab>(tabParam && validTabs.includes(tabParam) ? tabParam : 'overview')

  const region = useStoreConfig().region
  const { from: fyStart, to: fyEnd } = financialYear(istToday(new Date(), region?.timeZone), region?.fyStartMonth)

  const [allData, setAllData] = useState<Record<string, any>>({})
  const loaded = useRef(false)

  useEffect(() => {
    if (loaded.current) return
    loaded.current = true

    Promise.allSettled([
      fetch('/api/admin/financial/payables').then(r => r.json()),
      fetch('/api/admin/financial/transactions').then(r => r.json()),
      fetch(`/api/admin/financial/pl?from=${fyStart}&to=${fyEnd}`).then(r => r.json()),
      fetch(`/api/admin/financial/cashflow?from=${fyStart}&to=${fyEnd}`).then(r => r.json()),
    ]).then(results => {
      const [pay, txn, pl, cf] = results
      setAllData({
        payables: pay.status === 'fulfilled' && !pay.value?.error ? pay.value : null,
        transactions: txn.status === 'fulfilled' && !txn.value?.error ? txn.value : null,
        pl: pl.status === 'fulfilled' ? pl.value : null,
        cashflow: cf.status === 'fulfilled' ? cf.value : null,
      })
    })
  }, [])

  function handleTabChange(key: Tab) {
    setTab(key)
    // The chosen period rides along to every tab.
    const q = new URLSearchParams({ tab: key })
    for (const k of ['from', 'to']) if (searchParams.get(k)) q.set(k, searchParams.get(k)!)
    router.push(ap(`/admin/financial?${q}`), { scroll: false })
  }

  return (
    <TabActionsHost keepLine={tab === 'razorpay'}>
    <div className="space-y-5 max-md:space-y-4">
      <div data-tour="financial.tabs">
      <Tabs
        // i18n-keys: admin.commerce.financial.tabs.*
        tabs={TABS.filter(x => validTabs.includes(x.key)).map(x => ({ id: x.key, label: x.key === 'razorpay' && razorpayTab?.route ? t('financial.tabs.settlements') : t(`financial.tabs.${x.labelKey}`) }))}
        value={tab}
        onChange={handleTabChange}
      />
      </div>

      <div data-tour="financial.content">
        {tab === 'overview' && <OverviewTab />}
        {tab === 'receivables' && <ReceivablesTab />}
        {tab === 'payables' && <PayablesTab initialData={allData.payables ?? null} />}
        {tab === 'transactions' && <TransactionsTab />}
        {tab === 'bank' && <BankTab />}
        {tab === 'pl' && <PLTab />}
        {tab === 'cashflow' && <CashflowTab initialData={allData.cashflow ?? null} />}
        {tab === 'cod_remittance' && <CodRemittanceTab />}
        {tab === 'razorpay' && razorpayTab && (razorpayTab.route ? <RoutePayoutsTab ownPending={razorpayTab.ownPending} /> : <RazorpaySettlementsTab />)}
        {tab === 'marketplaces' && <MarketplaceSettlementsTab />}
        {tab === 'disputes' && <DisputesTab />}
        {tab === 'messaging' && <MessagingTab />}
        {tab === 'ai_costs' && <AiCostsTab />}
      </div>
    </div>
    </TabActionsHost>
  )
}
