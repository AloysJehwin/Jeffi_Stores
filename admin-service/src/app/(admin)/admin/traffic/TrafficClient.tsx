'use client'

import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { trafficInsights } from './traffic-insights'
import { useCallback, useEffect } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { TabActionsHost, Tabs, btnGhost } from '@/components/admin/channels/ui'
import { PageHeader } from '@/components/admin/kit/layout'
import { ErrorState } from '@/components/admin/kit/states'
import { PeriodBar, useOverviewData, usePeriod } from '@/components/admin/overview/kit'
import { TRAFFIC_TABS, parseTab, type TrafficTab, type TrafficTabData } from '@/lib/traffic/types'
import OverviewTab from './_components/OverviewTab'
import AcquisitionTab from './_components/AcquisitionTab'
import BehaviourTab from './_components/BehaviourTab'
import FunnelTab from './_components/FunnelTab'
import ProductsTab from './_components/ProductsTab'
import SearchTab from './_components/SearchTab'
import AudienceTab from './_components/AudienceTab'
import RealtimeTab from './_components/RealtimeTab'
import TrafficTabLoading from './_components/TrafficLoading'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

// Tabs with a report export.
const EXPORT_KEYS: Partial<Record<TrafficTab, string>> = {
  acquisition: 'traffic.sources',
  behaviour: 'traffic.pages',
  products: 'traffic.products',
  search: 'traffic.search',
  audience: 'traffic.audience',
}

export default function TrafficClient() {
  const t = useTranslations('admin.marketing')
  const india = useStoreIsIndia()
  const tc = useTranslations('common')
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  // Read on every render so back/forward and links switch the tab, not only the first mount.
  const tab = parseTab(sp.get('tab'))
  const [period, setPeriod] = usePeriod('30d')
  const live = tab === 'realtime'
  const url = live ? '/api/admin/traffic?tab=realtime' : `/api/admin/traffic?tab=${tab}&from=${period.from}&to=${period.to}`
  // Data is tagged with the URL it came from, so a tab never renders another tab's or period's data.
  const { data, error, loading, reload } = useOverviewData<{ tab: TrafficTab } & Record<string, any>>(url)

  const setTab = useCallback(
    (next: TrafficTab) => {
      const q = new URLSearchParams(sp.toString())
      q.set('tab', next)
      q.set('from', period.from)
      q.set('to', period.to)
      router.push(`${pathname}?${q}`, { scroll: false })
    },
    [sp, router, pathname, period.from, period.to]
  )

  useEffect(() => {
    if (!live) return
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') reload()
    }, 30_000)
    const onVisible = () => document.visibilityState === 'visible' && reload()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live])

  const ready = data && data.tab === tab ? data : null
  const key = `${tab}|${period.from}|${period.to}`

  return (
    <TabActionsHost>
    <div className="p-4 sm:p-6 space-y-5">
      <PageHeader title={t('traffic.title')} description={t('traffic.description')} />

      <div data-tour="traffic.tabs">
        <Tabs<TrafficTab> tabs={TRAFFIC_TABS.map(id => ({ id, label: t(`traffic.tabs.${id}`) }))} value={tab} onChange={setTab} />
      </div>

      {live ? (
        <p className="text-xs text-foreground-muted">{t('traffic.live')}</p>
      ) : (
        <PeriodBar tour="traffic.period" value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<>{EXPORT_KEYS[tab] && <ExportButton exportKey={EXPORT_KEYS[tab]!} range={{ from: period.from, to: period.to }} />}<PageInsights config={trafficInsights(t)} /></>} />
      )}

      <div data-tour="traffic.report">
      {error ? (
        <ErrorState body={error} actionNode={<button type="button" onClick={reload} className={btnGhost}>{tc('actions.retry')}</button>} />
      ) : !ready ? (
        <TrafficTabLoading tab={tab} abroad={!india} />
      ) : (
        <TabBody key={key} tab={tab} data={ready} />
      )}
      </div>
    </div>
    </TabActionsHost>
  )
}

function TabBody({ tab, data }: { tab: TrafficTab; data: any }) {
  switch (tab) {
    case 'overview':
      return <OverviewTab data={data as TrafficTabData['overview']} />
    case 'acquisition':
      return <AcquisitionTab data={data as TrafficTabData['acquisition']} />
    case 'behaviour':
      return <BehaviourTab data={data as TrafficTabData['behaviour']} />
    case 'funnel':
      return <FunnelTab data={data as TrafficTabData['funnel']} />
    case 'products':
      return <ProductsTab data={data as TrafficTabData['products']} />
    case 'search':
      return <SearchTab data={data as TrafficTabData['search']} />
    case 'audience':
      return <AudienceTab data={data as TrafficTabData['audience']} />
    case 'realtime':
      return <RealtimeTab data={data as TrafficTabData['realtime']} />
  }
}
