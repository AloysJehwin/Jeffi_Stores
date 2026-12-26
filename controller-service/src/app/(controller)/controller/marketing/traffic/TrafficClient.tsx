'use client'

import { useCallback, useEffect } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { TabActionsHost, Tabs, btnGhost } from '@/components/admin/channels/ui'
import { ListBusy, useListNav } from '@/components/admin/kit/list-busy'
import { ErrorState } from '@/components/admin/kit/states'
import { PeriodBar, useOverviewData, usePeriod } from '@/components/admin/overview/kit'
import { ECOM_TRAFFIC_TABS, parseEcomTrafficTab, type EcomTrafficTab, type EcomTrafficTabData } from '@controller/lib/marketing/ecom-traffic/types'
import OverviewTab from './_components/OverviewTab'
import AcquisitionTab from './_components/AcquisitionTab'
import BehaviourTab from './_components/BehaviourTab'
import FunnelTab from './_components/FunnelTab'
import AudienceTab from './_components/AudienceTab'
import RealtimeTab from './_components/RealtimeTab'
import TrafficTabLoading from './_components/TrafficLoading'

// The admin Traffic page's layout over ecom's own visits: tabs in ?tab, the period in ?from&to, Real-time refreshing itself.
export default function TrafficClient() {
  const t = useTranslations('controller.marketing')
  const sp = useSearchParams()
  const { push: tabPush, pending: tabPending } = useListNav()
  const pathname = usePathname()
  const tab = parseEcomTrafficTab(sp.get('tab'))
  const [period, setPeriod] = usePeriod('30d')
  const live = tab === 'realtime'
  const url = live ? '/api/controller/marketing/traffic?tab=realtime' : `/api/controller/marketing/traffic?tab=${tab}&from=${period.from}&to=${period.to}`
  // Data is tagged with the URL it came from, so a tab never renders another tab's or period's data.
  const { data, error, loading, reload } = useOverviewData<{ tab: EcomTrafficTab } & Record<string, any>>(url)

  const setTab = useCallback(
    (next: EcomTrafficTab) => {
      const q = new URLSearchParams(sp.toString())
      q.set('tab', next)
      q.set('from', period.from)
      q.set('to', period.to)
      tabPush(`${pathname}?${q}`, { scroll: false })
    },
    [sp, tabPush, pathname, period.from, period.to]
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
      <div className="space-y-5 max-md:space-y-4">
        {/* i18n-keys: controller.marketing.traffic.tabs.* */}
        <Tabs<EcomTrafficTab> tabs={ECOM_TRAFFIC_TABS.map(id => ({ id, label: t(`traffic.tabs.${id}`) }))} value={tab} onChange={setTab} />

        {live ? <p className="text-xs text-foreground-muted">{t('traffic.live')}</p> : <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} />}

        <ListBusy nav={false} busy={tabPending || loading} dim={!!ready}>
          {error ? (
            <ErrorState body={error} actionNode={<button type="button" onClick={reload} className={btnGhost}>{t('traffic.tryAgain')}</button>} />
          ) : !ready ? (
            <TrafficTabLoading tab={tab} />
          ) : (
            <TabBody key={key} tab={tab} data={ready} />
          )}
        </ListBusy>
      </div>
    </TabActionsHost>
  )
}

function TabBody({ tab, data }: { tab: EcomTrafficTab; data: any }) {
  switch (tab) {
    case 'overview':
      return <OverviewTab data={data as EcomTrafficTabData['overview']} />
    case 'acquisition':
      return <AcquisitionTab data={data as EcomTrafficTabData['acquisition']} />
    case 'behaviour':
      return <BehaviourTab data={data as EcomTrafficTabData['behaviour']} />
    case 'funnel':
      return <FunnelTab data={data as EcomTrafficTabData['funnel']} />
    case 'audience':
      return <AudienceTab data={data as EcomTrafficTabData['audience']} />
    case 'realtime':
      return <RealtimeTab data={data as EcomTrafficTabData['realtime']} />
  }
}
