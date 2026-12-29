'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { AlertCircle, FileBarChart, RefreshCw } from 'lucide-react'
import ClosableNote from '@/components/ui/ClosableNote'
import IconButton from '@/components/ui/IconButton'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { RangePresets, TabActionsHost, TabActionsPortal, Tabs, api, lastDays } from '@/components/admin/channels/ui'
import { ErrorState } from '@/components/admin/kit/states'
import { useActionToast } from '@/components/admin/kit/toast'
import { ChangeHistory, ChannelAlerts, JobRuns } from '@/components/admin/channels/ChannelPanels'
import ChannelProducts from '@/components/admin/channels/ChannelProducts'
import type { MerchantTab } from '@/lib/merchant/console-data'
import GoogleMerchantPanel from './GoogleMerchantPanel'
import { MERCHANT_TABS, MerchantTabLoading } from './skeletons'
import { BestSellersView, CompetitivenessView, InsightsView, IssuesView, OverviewView, PerformanceView } from './ReportTabs'
import { AccountView, PromotionsView, ShippingView } from './SettingsTabs'

// Tabs whose data comes from the console API (the rest render their own panels).
const DATA_TABS = new Set<MerchantTab>(['overview', 'issues', 'performance', 'competitiveness', 'insights', 'bestsellers', 'promotions', 'shipping', 'account'])
const RANGED = new Set<MerchantTab>(['overview', 'performance'])

const ALERT_PARAMS = ['percent', 'minProducts', 'minClicks', 'days']

export default function MerchantConsole({ connected }: { connected: boolean }) {
  const t = useTranslations('admin.marketing')
  const router = useRouter()
  const searchParams = useSearchParams()
  const tabParam = searchParams.get('tab') as MerchantTab | null
  const seesProducts = useHasScope('products:read')
  const tabs = MERCHANT_TABS.filter(id => id !== 'choice' || seesProducts)
  const [tab, setTabState] = useState<MerchantTab>(tabParam && tabs.includes(tabParam) ? tabParam : 'overview')
  const [range, setRange] = useState(() => lastDays(30, 1))
  const [loaded, setLoaded] = useState<{ tab: string; data: any } | null>(null)
  const data = loaded?.tab === tab ? loaded.data : null
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'reports' | 'status' | null>(null)
  const toast = useActionToast()
  const [reloadKey, setReloadKey] = useState(0)
  const reload = useCallback(() => setReloadKey(k => k + 1), [])
  const canWrite = useCanWrite('merchant_sync')

  useEffect(() => {
    setError(null)
    if (!connected || !DATA_TABS.has(tab)) return
    let live = true
    const qs = new URLSearchParams({ tab, from: range.from, to: range.to })
    api(`/api/admin/merchant/console?${qs}`).then(r => live && (r.ok ? setLoaded({ tab, data: r.data.data }) : setError(r.data.error || t('merchant.console.failedToLoad'))))
    return () => {
      live = false
    }
  }, [tab, range, connected, reloadKey, t])

  function setTab(next: MerchantTab) {
    setTabState(next)
    // The product list's filters are in the address too; to another tab they say something else.
    const params = new URLSearchParams(tab === 'choice' || next === 'choice' ? '' : searchParams.toString())
    params.set('tab', next)
    router.push(`${ap('/admin/merchant')}?${params.toString()}`, { scroll: false })
  }

  async function refresh(kind: 'reports' | 'status') {
    setBusy(kind)
    const r = await api('/api/admin/merchant/console/refresh', { method: 'POST', json: { kind } })
    setBusy(null)
    if (!r.ok) toast.error(r.data.error || t('merchant.console.refreshFailed'))
    else if (kind === 'status') toast.success(t('merchant.console.statusRefreshed', { total: String(r.data.summary?.total ?? 0) }))
    else if (r.data.status === 'success') toast.success(t('merchant.console.refreshed'))
    else {
      const text = t('merchant.console.problems', { problems: (r.data.errors ?? []).map((e: any) => `${e.step}: ${e.message}`).join('; ') })
      if (r.data.status === 'error') toast.error(text)
      else toast.warning(text)
    }
    reload()
  }

  if (!connected) {
    return (
      <div className="space-y-4">
      <div data-tour="merchant.notConnected">
      <ClosableNote id="merchant-not-connected" tone="red" icon={<AlertCircle />} blocking>
        {t('merchant.console.notConnected')}
      </ClosableNote>
      </div>
      {seesProducts && <ChannelProducts channel="gmc" tab="choice" />}
      </div>
    )
  }

  return (
    <TabActionsHost>
    <div className="space-y-4">
      {/* i18n-keys: admin.marketing.merchant.tabs.* */}
      <div data-tour="merchant.tabs">
      <Tabs
        tabs={tabs.map(id => ({ id, label: t(`merchant.tabs.${id}`) }))}
        value={tab}
        onChange={setTab}
        actions={
          canWrite && (
            <>
              <IconButton icon={RefreshCw} label={t('merchant.console.refreshStatus')} busy={busy === 'status'} onClick={() => refresh('status')} />
              <IconButton icon={FileBarChart} label={t('merchant.console.refreshReports')} busy={busy === 'reports'} onClick={() => refresh('reports')} />
            </>
          )
        }
      />
      </div>
      {RANGED.has(tab) && (
        <TabActionsPortal>
          <div data-tour="merchant.period" className="shrink-0">
            <RangePresets value={range} onChange={setRange} endOffset={1} />
          </div>
        </TabActionsPortal>
      )}
      {error ? (
        <ErrorState body={error} />
      ) : DATA_TABS.has(tab) && !data ? (
        <MerchantTabLoading tab={tab} />
      ) : (
        <div data-tour="merchant.report">
        <Body tab={tab} data={data} range={range} onChanged={reload} />
        </div>
      )}
    </div>
    </TabActionsHost>
  )
}

function Body({ tab, data, range, onChanged }: { tab: MerchantTab; data: any; range: { from: string; to: string }; onChanged: () => void }) {
  const t = useTranslations('admin.marketing')
  switch (tab) {
    case 'overview':
      return <OverviewView d={data} range={range} />
    case 'choice':
      return <ChannelProducts channel="gmc" tab="choice" />
    case 'products':
      return <GoogleMerchantPanel />
    case 'issues':
      return <IssuesView d={data} />
    case 'performance':
      return <PerformanceView d={data} range={range} />
    case 'competitiveness':
      return <CompetitivenessView d={data} />
    case 'insights':
      return <InsightsView d={data} onChanged={onChanged} />
    case 'bestsellers':
      return <BestSellersView d={data} />
    case 'promotions':
      return <PromotionsView d={data} onChanged={onChanged} />
    case 'shipping':
      return <ShippingView d={data} onChanged={onChanged} />
    case 'account':
      return <AccountView d={data} />
    case 'alerts':
      // i18n-keys: admin.marketing.merchant.alertParams.*
      return <ChannelAlerts channel="gmc" params={Object.fromEntries(ALERT_PARAMS.map(k => [k, t(`merchant.alertParams.${k}`)]))} />
    case 'changes':
      return <ChangeHistory channel="gmc" />
    case 'runs':
      return <JobRuns channel="gmc" labels={{ reports: t('merchant.runs.reports') }} />
  }
}
