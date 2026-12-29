'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { AlertCircle, Calculator, FileBarChart, RefreshCw, Trophy } from 'lucide-react'
import ClosableNote from '@/components/ui/ClosableNote'
import IconButton from '@/components/ui/IconButton'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { TabActionsHost, Tabs, api } from '@/components/admin/channels/ui'
import { ErrorState } from '@/components/admin/kit/states'
import { useActionToast } from '@/components/admin/kit/toast'
import { ChangeHistory, ChannelAlerts, JobRuns } from '@/components/admin/channels/ChannelPanels'
import ChannelProducts from '@/components/admin/channels/ChannelProducts'
import MarketplaceReturns from '@/components/admin/marketplace/MarketplaceReturns'
import ConversionsPanel from '@/components/admin/channels/ConversionsPanel'
import { FieldMapButton } from '@/components/admin/channels/FieldMapDialog'
import AmazonFbaInventory from './AmazonFbaInventory'
import AmazonFinanceSections from './AmazonFinanceSections'
import AmazonMerchantPanel from './AmazonMerchantPanel'
import { AmazonTabLoading } from './skeletons'
import { BuyboxView, FeesView, OrdersStockView, OverviewView, RepricerView, SalesView, SuppressedView } from './AmazonTabs'

type Tab = 'overview' | 'products' | 'sales' | 'orders' | 'returns' | 'listings' | 'conversions' | 'suppressed' | 'buybox' | 'fees' | 'repricer' | 'alerts' | 'changes' | 'runs'

const TABS: Tab[] = ['overview', 'products', 'sales', 'orders', 'returns', 'listings', 'conversions', 'suppressed', 'buybox', 'fees', 'repricer', 'alerts', 'changes', 'runs']
const DATA_TABS = new Set<Tab>(['overview', 'sales', 'suppressed', 'buybox', 'fees', 'repricer'])
const ALERT_PARAMS = ['minOffers', 'minMarginPct', 'hours', 'units']
const RUN_KINDS = ['pricing', 'fees', 'orders', 'stock', 'reports']

export default function AmazonConsole({ connected }: { connected: boolean }) {
  const t = useTranslations('admin.marketing')
  const router = useRouter()
  const searchParams = useSearchParams()
  const tabParam = searchParams.get('tab') as Tab | null
  const seesProducts = useHasScope('products:read')
  const tabs = TABS.filter(id => id !== 'products' || seesProducts)
  const [tab, setTabState] = useState<Tab>(tabParam && tabs.includes(tabParam) ? tabParam : 'overview')
  const [loaded, setLoaded] = useState<{ tab: string; data: any } | null>(null)
  const data = loaded?.tab === tab ? loaded.data : null
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const toast = useActionToast()
  const setBanner = useCallback((b: { ok: boolean; text: string } | null) => b && toast.result(b), [toast])
  const [reloadKey, setReloadKey] = useState(0)
  const reload = useCallback(() => setReloadKey(k => k + 1), [])
  const canWrite = useCanWrite('amazon')

  useEffect(() => {
    setError(null)
    if (!connected || !DATA_TABS.has(tab)) return
    let live = true
    api(`/api/admin/amazon/console?tab=${tab}`).then(r => live && (r.ok ? setLoaded({ tab, data: r.data.data }) : setError(r.data.error || t('amazon.console.loadFailed'))))
    return () => {
      live = false
    }
  }, [tab, connected, reloadKey, t])

  function setTab(next: Tab) {
    setTabState(next)
    // The product list's filters are in the address too; to another tab they say something else.
    const params = new URLSearchParams(tab === 'products' || next === 'products' ? '' : searchParams.toString())
    params.set('tab', next)
    router.push(`${ap('/admin/amazon')}?${params.toString()}`, { scroll: false })
  }

  async function refresh(kind: 'status' | 'offers' | 'fees' | 'reports') {
    setBusy(kind)
    setBanner(null)
    const r = await api('/api/admin/amazon/console/refresh', { method: 'POST', json: { kind } })
    setBusy(null)
    if (!r.ok) setBanner({ ok: false, text: r.data.error || t('amazon.console.refreshFailed') })
    else if (r.data.status && r.data.status !== 'success')
      setBanner({ ok: false, text: t('amazon.console.refreshedWithProblems', { problems: (r.data.errors ?? []).map((e: any) => `${e.step}: ${e.message}`).join('; ') }) })
    // i18n-keys: admin.marketing.amazon.console.refreshed.*
    else setBanner({ ok: true, text: t(`amazon.console.refreshed.${kind}`) })
    reload()
  }

  if (!connected) {
    return (
      <div className="space-y-4">
        <ClosableNote id="amazon-not-connected" tone="red" icon={<AlertCircle />} blocking>{t('amazon.console.notConnected')}</ClosableNote>
        {seesProducts && <ChannelProducts channel="amazon" tab="products" />}
      </div>
    )
  }

  return (
    <TabActionsHost keepLine={tab === 'listings'}>
    <div className="space-y-4">
      <div data-tour="amazon.tabs">
      <Tabs
        tabs={tabs.map(id => ({ id, label: t(`amazon.tabs.${id}`) }))}
        value={tab}
        onChange={setTab}
        actions={
          <>
            {tab === 'listings' && <FieldMapButton channel="amazon" />}
            {canWrite && (
            <span data-tour="amazon.refresh" className="inline-flex items-center gap-1.5">
              <IconButton icon={RefreshCw} label={t('amazon.console.refreshStatus')} busy={busy === 'status'} onClick={() => refresh('status')} />
              <IconButton icon={Trophy} label={t('amazon.console.refreshOffers')} busy={busy === 'offers'} onClick={() => refresh('offers')} />
              <IconButton icon={Calculator} label={t('amazon.console.refreshFees')} busy={busy === 'fees'} onClick={() => refresh('fees')} />
              <IconButton icon={FileBarChart} label={t('amazon.console.collectReports')} busy={busy === 'reports'} onClick={() => refresh('reports')} />
            </span>
            )}
          </>
        }
      />
      </div>
      <div data-tour="amazon.content">
      {error ? (
        <ErrorState body={error} />
      ) : DATA_TABS.has(tab) && !data ? (
        <AmazonTabLoading tab={tab} />
      ) : (
        <Body tab={tab} data={data} onChanged={reload} reloadKey={reloadKey} />
      )}
      </div>
    </div>
    </TabActionsHost>
  )
}

// i18n-keys: admin.marketing.amazon.alertParams.*
// i18n-keys: admin.marketing.amazon.runs.*
function Body({ tab, data, onChanged, reloadKey }: { tab: Tab; data: any; onChanged: () => void; reloadKey: number }) {
  const t = useTranslations('admin.marketing')
  const labels = (group: string, keys: string[]) => Object.fromEntries(keys.map(k => [k, t(`amazon.${group}.${k}`)]))
  switch (tab) {
    case 'overview':
      return <OverviewView d={data} />
    case 'products':
      return <ChannelProducts channel="amazon" tab="products" />
    case 'sales':
      return (
        <div className="space-y-5 max-md:space-y-4">
          <SalesView d={data} />
          <AmazonFinanceSections d={data?.finance} />
        </div>
      )
    case 'orders':
      return (
        <div className="space-y-5 max-md:space-y-4">
          <OrdersStockView onChanged={onChanged} />
          <AmazonFbaInventory reloadKey={reloadKey} />
        </div>
      )
    case 'returns':
      return <MarketplaceReturns channel="amazon" />
    case 'listings':
      return <AmazonMerchantPanel />
    case 'conversions':
      return <ConversionsPanel channel="amazon" />
    case 'suppressed':
      return <SuppressedView d={data} />
    case 'buybox':
      return <BuyboxView d={data} onChanged={onChanged} />
    case 'fees':
      return <FeesView d={data} />
    case 'repricer':
      return <RepricerView d={data} onChanged={onChanged} />
    case 'alerts':
      return <ChannelAlerts channel="amazon" params={labels('alertParams', ALERT_PARAMS)} />
    case 'changes':
      return <ChangeHistory channel="amazon" />
    case 'runs':
      return <JobRuns channel="amazon" labels={labels('runs', RUN_KINDS)} />
  }
}
