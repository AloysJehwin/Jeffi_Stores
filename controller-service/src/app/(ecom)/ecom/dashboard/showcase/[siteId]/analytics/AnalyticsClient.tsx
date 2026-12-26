'use client'

import { useCallback, useEffect, useMemo } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { ArrowLeft, Inbox } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { btnGhost } from '@/components/admin/channels/ui'
import { ListBusy, useListNav } from '@/components/admin/kit/list-busy'
import { ErrorState } from '@/components/admin/kit/states'
import { PeriodBar, useOverviewData, usePeriod } from '@/components/admin/overview/kit'
import { PageInsights } from '@/components/admin/insights'
import { SHOWCASE_TABS, parseShowcaseTab, type ShowcaseTab, type ShowcaseTabData } from '@/lib/traffic/showcase-types'
import type { ShowcaseStatus } from '@/lib/showcase/types'
import PageHeader from '../../../_components/PageHeader'
import Truncate from '../../Truncate'
import { Segmented } from '../../../../_ui/choice'
import OverviewTab from './_components/OverviewTab'
import AcquisitionTab from './_components/AcquisitionTab'
import BehaviourTab from './_components/BehaviourTab'
import FunnelTab from './_components/FunnelTab'
import LeadsTab from './_components/LeadsTab'
import AudienceTab from './_components/AudienceTab'
import RealtimeTab from './_components/RealtimeTab'
import AnalyticsTabLoading from './_components/AnalyticsLoading'
import { showcaseInsights } from './_components/showcase-insights'

const secondary =
  'inline-flex max-w-full items-center justify-center gap-1.5 rounded-full border border-border-default px-4 py-2 max-md:py-1.5 text-sm font-semibold text-foreground transition-colors hover:bg-surface-secondary max-md:min-h-control'

/** The admin Traffic page's layout over one Showcase: tabs in ?tab, the period in ?from&to. */
export default function AnalyticsClient({ siteId, name, host, status, tenantSlug }: { siteId: string; name: string; host: string; status: ShowcaseStatus; tenantSlug: string }) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  const sp = useSearchParams()
  const { push: tabPush, pending: tabPending } = useListNav()
  const pathname = usePathname()
  const tab = parseShowcaseTab(sp.get('tab'))
  const [period, setPeriod] = usePeriod('30d')
  const live = tab === 'realtime'
  const insights = useMemo(() => showcaseInsights(t, siteId, tenantSlug), [t, siteId, tenantSlug])
  const base = `/api/ecom/showcase/${siteId}/analytics?tenant=${encodeURIComponent(tenantSlug)}`
  const url = live ? `${base}&tab=realtime` : `${base}&tab=${tab}&from=${period.from}&to=${period.to}`
  const { data, error, loading, reload } = useOverviewData<{ tab: ShowcaseTab } & Record<string, any>>(url)

  const setTab = useCallback(
    (next: ShowcaseTab) => {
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
  const query = `?tenant=${encodeURIComponent(tenantSlug)}`

  return (
    <>
      <div className="break-words">
        <PageHeader
          eyebrow={t('showcase.analytics.eyebrow')}
          title={name}
          description={t('showcase.analytics.description', { host })}
          actions={
            <>
              <Link href={`/dashboard/showcase/${siteId}${query}`} className={secondary}>
                <ArrowLeft className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.actions.site')}</Truncate>
              </Link>
              <Link href={`/dashboard/showcase/${siteId}/leads${query}`} className={secondary}>
                <Inbox className="h-4 w-4 shrink-0" /> <Truncate>{t('showcase.actions.enquiries')}</Truncate>
              </Link>
            </>
          }
        />
      </div>

      <div className="space-y-5 max-md:space-y-4">
        {status !== 'live' && (
          <p className="rounded-xl org-peach px-4 py-3 text-sm text-foreground">
            {status === 'draft' ? t('showcase.analytics.draftNote') : t('showcase.analytics.pausedNote')}
          </p>
        )}

        {/* As the console's tab line (kit TabStrip): the period at the end of the tabs' row, above them where both don't fit, under them on phones. */}
        <div className="flex flex-wrap-reverse items-center justify-end gap-x-3 gap-y-2 max-md:flex-wrap max-md:gap-y-4">
          {/* i18n-keys: controller.ecom.showcase.analytics.tabs.* */}
          <Segmented<ShowcaseTab> options={SHOWCASE_TABS.map(id => ({ value: id, label: t(`showcase.analytics.tabs.${id}`) }))} value={tab} onChange={setTab} ariaLabel={t('showcase.actions.analytics')} wrap="rows" className="me-auto" />
          {!live && <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={insights} />} compact />}
        </div>
        {live && <p className="text-xs text-foreground-muted">{t('showcase.analytics.liveNote')}</p>}

        <ListBusy nav={false} busy={tabPending || loading} dim={!!ready}>
          {error ? (
            <ErrorState body={error} actionNode={<button type="button" onClick={reload} className={btnGhost}>{t('showcase.analytics.tryAgain')}</button>} />
          ) : (
            // One tab or range fades out before the next fades in; a refresh of the same one doesn't move.
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={ready ? key : `loading|${tab}`}
                initial={reduce ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0, transition: { duration: reduce ? 0 : 0.4, ease: [0.2, 0.7, 0.2, 1] } }}
                exit={{ opacity: 0, transition: { duration: reduce ? 0 : 0.15 } }}
              >
                {ready ? (
                  <TabBody tab={tab} data={ready} csvHref={`${base}&format=csv&from=${period.from}&to=${period.to}`} inboxHref={`/dashboard/showcase/${siteId}/leads${query}`} />
                ) : (
                  <AnalyticsTabLoading tab={tab} />
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </ListBusy>
      </div>
    </>
  )
}

function TabBody({ tab, data, csvHref, inboxHref }: { tab: ShowcaseTab; data: any; csvHref: string; inboxHref: string }) {
  switch (tab) {
    case 'overview':
      return <OverviewTab data={data as ShowcaseTabData['overview']} />
    case 'acquisition':
      return <AcquisitionTab data={data as ShowcaseTabData['acquisition']} />
    case 'behaviour':
      return <BehaviourTab data={data as ShowcaseTabData['behaviour']} />
    case 'funnel':
      return <FunnelTab data={data as ShowcaseTabData['funnel']} />
    case 'leads':
      return <LeadsTab data={data as ShowcaseTabData['leads']} csvHref={csvHref} inboxHref={inboxHref} />
    case 'audience':
      return <AudienceTab data={data as ShowcaseTabData['audience']} />
    case 'realtime':
      return <RealtimeTab data={data as ShowcaseTabData['realtime']} />
  }
}
