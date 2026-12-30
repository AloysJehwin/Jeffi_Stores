'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Plug } from 'lucide-react'
import ConnectionsGear, { type ConnectionState } from '@/components/admin/ConnectionsGear'
import BrandApprovalsPanel from '@/components/admin/channels/BrandApprovalsPanel'
import ChannelProducts from '@/components/admin/channels/ChannelProducts'
import ConversionsPanel from '@/components/admin/channels/ConversionsPanel'
import { FieldMapButton } from '@/components/admin/channels/FieldMapDialog'
import { ChangeHistory, ChannelAlerts, JobRuns } from '@/components/admin/channels/ChannelPanels'
import { Section, TabActionsHost, Tabs, api, btnGhost, when } from '@/components/admin/channels/ui'
import { CopyValue } from '@/components/admin/kit/actions'
import { PageHeader } from '@/components/admin/kit/layout'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { EmptyState, ErrorState } from '@/components/admin/kit/states'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { ap } from '@/lib/shared/admin-path'
import { oauthFailureText, oauthNetworkName } from '@/lib/integrations/oauth-networks'
import type { MarketplaceConnectionStatus } from '@/lib/marketplace/connection-route'
import { consoleApiBase, consolePagePath, salesChannel } from '@/lib/marketplace/channels'
import { CHANNEL_LABEL } from '@/lib/marketplace/types'
import { isStandardChannel } from '@/lib/channel-standard/types'
import AjioReportImport from './AjioReportImport'
import ConnectPanel, { modeBadge } from './ConnectPanel'
import InventoryPanel from './InventoryPanel'
import ListingsMapper from './ListingsMapper'
import MarketplaceOverview from './MarketplaceOverview'
import MarketplaceReturns from './MarketplaceReturns'
import ChannelOrders from './ChannelOrders'
import SettlementsPanel from './SettlementsPanel'
import { MarketplaceBodyLoading } from './skeletons'
import { CHANNEL_PANELS } from './channel-panels'

type Channel = MarketplaceConnectionStatus['channel']
type Tab = 'overview' | 'products' | 'import' | 'orders' | 'returns' | 'listings' | 'conversions' | 'brands' | 'inventory' | 'settlements' | 'alerts' | 'changes' | 'runs'

const TABS: Tab[] = ['overview', 'products', 'orders', 'returns', 'listings', 'conversions', 'brands', 'inventory', 'settlements', 'alerts', 'changes', 'runs']

// Choosing products, template fill, photo packs, conversions and brand approvals need no seller credentials, so they
// work before connecting.
const OPEN_TABS: Tab[] = ['products', 'listings', 'conversions', 'brands']

// AJIO has no seller API, so its reports are imported here.
// How products convert (and the field map) needs a product standard (lib/channel-standard): the others send the store's own values.
const tabsFor = (channel: Channel): Tab[] => (salesChannel(channel)?.tabs ?? TABS).filter(id => id !== 'conversions' || isStandardChannel(channel))

const TITLE: Record<Channel, string> = CHANNEL_LABEL

/** Console shell for Myntra, AJIO and Flipkart: the connection lives in the gear; tabs fill in as they land. */
export default function MarketplaceConsole({ channel }: { channel: Channel }) {
  const router = useRouter()
  const sp = useSearchParams()
  const t = useTranslations('admin.marketing')
  const title = TITLE[channel]
  const seesProducts = useHasScope('products:read')
  const tabs = tabsFor(channel).filter(id => id !== 'products' || seesProducts)
  const tabParam = sp.get('tab') as Tab | null
  const [tab, setTabState] = useState<Tab>(tabParam && tabs.includes(tabParam) ? tabParam : 'overview')
  const [status, setStatus] = useState<MarketplaceConnectionStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [gearOpen, setGearOpen] = useState(false)
  const [token, setToken] = useState<string | null>(null)
  const canWrite = useCanWrite(channel)
  const toast = useActionToast()

  const load = useCallback(async () => {
    const r = await api<MarketplaceConnectionStatus>(`${consoleApiBase(channel)}/connection`)
    if (r.ok) {
      setStatus(r.data)
      setError(null)
    } else setError(r.data.error || t('marketplace.common.loadFailed'))
  }, [channel, t])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    if (sp.get('connect') === '1') setGearOpen(true)
  }, [sp])
  // Back from a marketplace sign-in (?connected=1, or 0 with an error).
  const signInReported = useRef(false)
  useEffect(() => {
    const connected = sp.get('connected')
    if (!connected || signInReported.current) return
    signInReported.current = true
    if (connected === '1') toast.result({ ok: true, text: t('marketplace.console.connected', { channel: title }) })
    else {
      const reasons = {
        location_required: t('marketplace.console.signIn.locationRequired'),
        not_configured: t('marketplace.console.signIn.notConfigured'),
        bad_state: t('marketplace.console.signIn.badState'),
        missing_params: t('marketplace.console.signIn.missingParams'),
      }
      toast.error(oauthFailureText(oauthNetworkName(sp.get('provider'), title), sp.get('error'), reasons))
      setGearOpen(true)
    }
  }, [sp, title, toast, t])

  const onChanged = useCallback(
    (msg?: string) => {
      if (msg) toast.result({ ok: true, text: msg })
      load()
    },
    [load, toast]
  )
  const onToken = (next: string) => {
    setToken(next)
    setGearOpen(true)
  }

  function setTab(next: Tab) {
    setTabState(next)
    // The product list's filters are in the address too; to another tab they say something else.
    const params = new URLSearchParams(tab === 'products' || next === 'products' ? '' : sp.toString())
    params.set('tab', next)
    router.push(`${ap(consolePagePath(channel))}?${params.toString()}`, { scroll: false })
  }

  const state: ConnectionState = status?.connected ? 'connected' : 'none'
  const panel = status && <ConnectPanel status={status} canWrite={canWrite} onChanged={onChanged} token={token} onToken={onToken} />

  return (
    <div className="space-y-5 max-md:space-y-4">
      <PageHeader
        title={title}
        // i18n-keys: admin.marketing.marketplace.info.*
        description={t(`marketplace.info.${channel}.description`)}
        badges={status?.connected ? modeBadge(status.mode) : null}
        actions={
          <span data-tour={`${channel}.connect`} className="inline-flex">
          <ConnectionsGear title={t('marketplace.console.connectionTitle', { channel: title })} scope={channel} state={state} open={gearOpen} onOpenChange={setGearOpen}>
            {panel || (error ? <p className="text-sm text-foreground-muted [overflow-wrap:anywhere]">{error}</p> : <LoadingLines lines={3} />)}
          </ConnectionsGear>
          </span>
        }
      />

      {!status ? (
        error ? <ErrorState body={error} /> : <MarketplaceBodyLoading tab={tab} channel={channel} />
      ) : (
        <TabActionsHost>
          {/* i18n-keys: admin.marketing.marketplace.tabs.* */}
          <div data-tour={`${channel}.tabs`}>
            <Tabs tabs={tabs.map(id => ({ id, label: t(`marketplace.tabs.${id}`) }))} value={tab} onChange={setTab} actions={tab === 'listings' && isStandardChannel(channel) ? <FieldMapButton channel={channel} /> : undefined} />
          </div>
          <div data-tour={`${channel}.content`}>
            <Body tab={tab} channel={channel} status={status} panel={panel} onOpen={() => setGearOpen(true)} onImport={() => setTab('import')} />
          </div>
        </TabActionsHost>
      )}
    </div>
  )
}

function Body({
  tab,
  channel,
  status,
  panel,
  onOpen,
  onImport,
}: {
  tab: Tab
  channel: Channel
  status: MarketplaceConnectionStatus
  panel: React.ReactNode
  onOpen: () => void
  onImport: () => void
}) {
  const t = useTranslations('admin.marketing')
  const name = TITLE[channel]
  if (!status.connected && !OPEN_TABS.includes(tab)) {
    if (tab === 'overview') return <Section title={t('marketplace.console.connect', { channel: name })}>{panel}</Section>
    return (
      <EmptyState
        icon={<Plug className="h-5 w-5" />}
        title={t('marketplace.console.connectFirst', { channel: name })}
        body={t('marketplace.console.enterDetails', { channel: name })}
        actionNode={
          <button type="button" className={btnGhost} onClick={onOpen}>
            {t('marketplace.console.connectButton')}
          </button>
        }
      />
    )
  }
  if (tab === 'products') return <ChannelProducts channel={channel} tab="products" />
  const own = CHANNEL_PANELS[channel] ?? {}
  if (tab === 'import') return own.files ? <own.files channel={channel} /> : <AjioReportImport />
  if (tab === 'alerts') return <ChannelAlerts channel={channel} />
  if (tab === 'changes') return <ChangeHistory channel={channel} />
  if (tab === 'runs') return <JobRuns channel={channel} />
  if (tab === 'orders') return withOwn(own.orders, channel, <ChannelOrders channel={channel} />)
  if (tab === 'returns') return withOwn(own.returns, channel, <MarketplaceReturns channel={channel} />)
  if (tab === 'listings') {
    if (!own.listings) return <ListingsMapper channel={channel} />
    return (
      <div className="space-y-5 max-md:space-y-4">
        <own.listings channel={channel} />
        <ListingsMapper channel={channel} />
      </div>
    )
  }
  if (tab === 'brands') return <BrandApprovalsPanel channel={channel} />
  if (tab === 'conversions' && isStandardChannel(channel)) return <ConversionsPanel channel={channel} />
  if (tab === 'inventory') return <InventoryPanel channel={channel} byFile={channel === 'ajio' && status.mode !== 'mock'} />
  if (tab === 'settlements') return <SettlementsPanel channel={channel} />
  return (
    <div className="space-y-5 max-md:space-y-4">
    <MarketplaceOverview channel={channel} />
    {own.overview && <own.overview channel={channel} />}
    <Section title={t('marketplace.console.connection')}>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="text-xs text-foreground-muted">{t('marketplace.common.mode')}</dt>
          <dd className="mt-0.5">{modeBadge(status.mode)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-foreground-muted">{t('marketplace.console.lastEvent')}</dt>
          <dd className="mt-0.5 text-sm text-foreground">{status.lastEventAt ? when(status.lastEventAt) : t('marketplace.console.noEventYet')}</dd>
        </div>
        {channel === 'ajio' ? (
          <div className="min-w-0 sm:col-span-2">
            <dt className="text-xs text-foreground-muted">{t('marketplace.console.howArrive')}</dt>
            <dd className="mt-0.5 text-sm text-foreground">{t('marketplace.console.ajioArrival')}</dd>
          </div>
        ) : (
          <div className="min-w-0 sm:col-span-2">
            <dt className="text-xs text-foreground-muted">{t('marketplace.common.pushUrl')}</dt>
            <dd className="mt-0.5 flex min-w-0 items-center gap-2">
              <code className="min-w-0 break-all text-xs text-foreground">{status.pushUrl}</code>
              <CopyValue value={status.pushUrl} label={t('marketplace.common.copyPushUrl')} />
            </dd>
          </div>
        )}
      </dl>
      {channel === 'ajio' && (
        <button type="button" className={`mt-3 ${btnGhost}`} onClick={onImport}>
          {t('marketplace.tabs.import')}
        </button>
      )}
      {channel !== 'ajio' && !status.lastEventAt && (
        <p className="mt-3 text-xs text-foreground-muted">{t('marketplace.console.noOrders', { channel: name })}</p>
      )}
    </Section>
    </div>
  )
}

/** A channel's own panel above a shared one. */
function withOwn(Own: React.ComponentType<{ channel: string }> | undefined, channel: string, shared: React.ReactNode) {
  if (!Own) return shared
  return (
    <div className="space-y-5 max-md:space-y-4">
      <Own channel={channel} />
      {shared}
    </div>
  )
}
