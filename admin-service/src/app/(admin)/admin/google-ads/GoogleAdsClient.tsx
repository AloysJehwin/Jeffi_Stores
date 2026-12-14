'use client'

import ShareMenu from '@/components/admin/share/ShareMenu'
import { CurrentPageIcon } from '@/components/admin/kit/page-icon'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { codeLabel } from '@/lib/i18n/code-label'
import { ArrowLeftRight, Megaphone, PlugZap, RefreshCw, Unplug } from 'lucide-react'
import { btnGhost, TabActionsHost, TabActionsPortal, Tabs } from '@/components/admin/channels/ui'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import ConnectionsGear, { NotConnectedState, type ConnectionState } from '@/components/admin/ConnectionsGear'
import DatePicker from '@/components/ui/DatePicker'
import { ap } from '@/lib/shared/admin-path'
import { oauthNetworkName } from '@/lib/integrations/oauth-networks'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { formatCid } from '@/lib/google-ads/format'
import type { AdsConnectionStatus } from '@/lib/google-ads/connection'
import type { AdsTab } from '@/lib/google-ads/report'
import { AdsManageProvider } from './_components/ManageContext'
import { NewCampaignButton } from './_components/CampaignWizard'
import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'
import WizardDrafts from '@/components/admin/drafts/WizardDrafts'
import ConnectPanel, { NotConfigured } from './_components/ConnectPanel'
import OwnAppPanel from '@/components/admin/integrations/OwnAppPanel'
import ConversionsView from './_components/ConversionsView'
import ExperimentsView from './_components/ExperimentsView'
import AudiencesView from './_components/AudiencesView'
import { GoogleAdsTabLoading, statusText } from './_components/skeletons'
import {
  OverviewView,
  CampaignsView,
  AdGroupsView,
  KeywordsView,
  ProductsView,
  LocationsView,
  RecommendationsView,
  ChangesView,
  SyncView,
} from './_components/ReportViews'

type PageTab = AdsTab | 'drafts'

const TAB_IDS: PageTab[] = ['overview', 'campaigns', 'adgroups', 'keywords', 'products', 'locations', 'recommendations', 'changes', 'conversions', 'experiments', 'audiences', 'sync', 'drafts']

const PRESETS = [7, 14, 30, 90]

const iso = (d: Date) => d.toISOString().slice(0, 10)
function lastDays(n: number) {
  const to = new Date()
  const from = new Date()
  from.setDate(from.getDate() - (n - 1))
  return { from: iso(from), to: iso(to) }
}

const ERRORS: Record<string, string> = {
  not_configured: 'notConfigured',
  bad_state: 'badState',
  scope_not_granted: 'scopeNotGranted',
  access_denied: 'accessDenied',
  missing_params: 'missingParams',
}

export default function GoogleAdsClient({
  initialStatus,
  currency,
  hasData,
}: {
  initialStatus: AdsConnectionStatus
  currency: string
  hasData: boolean
}) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const router = useRouter()
  const searchParams = useSearchParams()
  const tabParam = searchParams.get('tab') as PageTab | null
  const resumeDraft = searchParams.get('draft')
  const [tab, setTabState] = useState<PageTab>(tabParam && TAB_IDS.includes(tabParam) ? tabParam : 'overview')
  const [status, setStatus] = useState(initialStatus)
  const [range, setRange] = useState(() => lastDays(30))
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(initialStatus.connected)
  const [loadError, setLoadError] = useState<string | null>(null)
  const toast = useActionToast()
  // Action responses are toasts; null (the old "clear the banner") is a no-op.
  const setBanner = useCallback((b: { ok: boolean; text: string; warn?: boolean } | null) => b && toast.result({ ok: b.ok, text: b.text }, { warning: b.warn }), [toast])
  const [busy, setBusy] = useState<'sync' | 'test' | 'disconnect' | null>(null)
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)
  const [showConnect, setShowConnect] = useState(false)
  const [gearOpen, setGearOpen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const reload = useCallback(() => setReloadKey(k => k + 1), [])

  useEffect(() => {
    if (searchParams.get('connect') === '1') setGearOpen(true)
  }, [searchParams])

  // OAuth return (?connected=...) shows once, then the URL is cleaned.
  useEffect(() => {
    const connected = searchParams.get('connected')
    if (!connected) return
    if (connected === '0') {
      const name = oauthNetworkName(searchParams.get('provider'), 'Google Ads')
      const error = searchParams.get('error') || 'exchange_failed'
      let detail = error
      try {
        detail = decodeURIComponent(error)
      } catch {}
      const reason = ERRORS[error]
      setBanner({ ok: false, text: reason ? t('googleAds.page.connectFailedReason', { name, reason: t(`googleAds.page.errors.${reason}`) }) : t('googleAds.page.connectFailedDetail', { name, detail }) })
    } else if (searchParams.get('pick')) {
      setBanner({ ok: true, text: t('googleAds.page.signedInPick') })
    }
    if (connected === '0' || searchParams.get('pick')) setGearOpen(true)
    const url = new URL(window.location.href)
    ;['connected', 'provider', 'error', 'pick'].forEach(k => url.searchParams.delete(k))
    window.history.replaceState(null, '', url.toString())
  }, [searchParams, t])

  const refreshStatus = useCallback(async () => {
    const r = await fetch('/api/admin/google-ads/connection', { credentials: 'include' })
    if (r.ok) setStatus(await r.json())
  }, [])

  const connected = status.connected
  useEffect(() => {
    if (!connected || tab === 'drafts') return
    setLoading(true)
    setLoadError(null)
    const qs = new URLSearchParams({ tab, from: range.from, to: range.to })
    fetch(`/api/admin/google-ads/report?${qs}`, { credentials: 'include' })
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || t('googleAds.page.loadFailed'))
        setData(d.data)
      })
      .catch(e => setLoadError(e.message))
      .finally(() => setLoading(false))
  }, [tab, range, connected, reloadKey, t])

  function setTab(next: PageTab) {
    setData(null)
    setTabState(next)
    const params = new URLSearchParams(searchParams.toString())
    params.set('tab', next)
    router.push(`${ap('/admin/google-ads')}?${params.toString()}`, { scroll: false })
  }

  async function action(kind: 'sync' | 'test' | 'disconnect') {
    setBusy(kind)
    try {
      if (kind === 'test') {
        const r = await fetch('/api/admin/google-ads/test', { credentials: 'include' })
        const d = await r.json().catch(() => ({}))
        setBanner({ ok: !!d.ok, text: d.message || d.error || t('googleAds.page.testFailed') })
      } else if (kind === 'sync') {
        const r = await fetch('/api/admin/google-ads/sync', { method: 'POST', credentials: 'include' })
        const d = await r.json().catch(() => ({}))
        if (!r.ok) setBanner({ ok: false, text: d.error || t('googleAds.page.syncFailed') })
        else
          setBanner({
            ok: d.status !== 'error',
            warn: d.status !== 'success',
            text:
              d.status === 'success'
                ? t('googleAds.page.synced')
                : t('googleAds.page.syncStatus', { status: statusText(t, d.status, 'statusInline'), errors: (d.errors ?? []).map((e: any) => `${e.step}: ${e.message}`).join('; ') }),
          })
      } else {
        const r = await fetch('/api/admin/google-ads/connection', { method: 'DELETE', credentials: 'include' })
        const d = await r.json().catch(() => ({}))
        if (!r.ok) setBanner({ ok: false, text: d.error || t('googleAds.page.disconnectFailed') })
        else {
          setBanner({ ok: true, text: t('googleAds.page.disconnected') })
          await refreshStatus()
        }
        setConfirmDisconnect(false)
      }
    } finally {
      setBusy(null)
      if (kind === 'sync') setReloadKey(k => k + 1)
    }
  }

  const envReady = status.env.developerToken || !!status.ownCredentials?.developerToken
  const canWrite = useCanWrite('google_ads')

  const state: ConnectionState = connected ? 'connected' : status.pendingAccount ? 'pending' : 'none'
  const accountName = status.accountName || t('googleAds.page.accountFallback')
  const via = connected ? t(`googleAds.page.via.${status.connectedVia ?? 'oauth'}`) : ''
  const accountLine = !connected
    ? t('googleAds.page.subtitle')
    : status.loginCustomerId
      ? t('googleAds.page.accountLineManager', { name: accountName, id: formatCid(status.customerId), manager: formatCid(status.loginCustomerId), via })
      : t('googleAds.page.accountLine', { name: accountName, id: formatCid(status.customerId), via })
  const tabs: { id: PageTab; label: ReactNode }[] = TAB_IDS.map(id => ({
    id,
    label: id === 'drafts' ? <DraftsTabLabel type="google_ads_campaign" label={t('googleAds.tabs.drafts')} /> : t(`googleAds.tabs.${id}`),
  }))
  return (
    <div className="p-4 sm:p-6 space-y-5">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <CurrentPageIcon />
          <div className="min-w-0">
          {/* i18n-ignore: brand name */}
          <h1 className="text-2xl font-bold text-foreground">Google Ads</h1>
          <p className="text-sm text-foreground-muted mt-0.5 break-words line-clamp-2" title={accountLine}>
            {accountLine}
          </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <ShareMenu title="Google Ads" />
          <ConnectionsGear
            title={t('googleAds.page.connectionTitle')}
            scope="google_ads"
            state={state}
            open={gearOpen}
            onOpenChange={setGearOpen}
          >
            {!envReady && <NotConfigured status={status} />}
            {connected && (
              <div className="rounded-xl border border-border-default p-4 space-y-2">
                <p className="text-sm font-medium text-foreground">
                  {accountName} <span className="text-foreground-muted">{formatCid(status.customerId)}</span>
                </p>
                <p className="text-xs text-foreground-muted">
                  {status.loginCustomerId ? t('googleAds.page.managerVia', { manager: formatCid(status.loginCustomerId), via }) : via}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button type="button" className={btnGhost} disabled={busy === 'test'} onClick={() => action('test')}>
                    <PlugZap className="w-4 h-4" /> {t('googleAds.page.testConnection')}
                  </button>
                  {canWrite && (
                    <button type="button" className={btnGhost} onClick={() => setShowConnect(s => !s)}>
                      <ArrowLeftRight className="w-4 h-4" /> {t('googleAds.page.changeAccount')}
                    </button>
                  )}
                  {canWrite && status.connectedVia !== 'platform' && (
                    <button
                      type="button"
                      className={`${btnGhost} !text-red-600 dark:!text-red-400`}
                      disabled={busy === 'disconnect'}
                      onClick={() => setConfirmDisconnect(true)}
                    >
                      <Unplug className="w-4 h-4" /> {t('googleAds.page.disconnect')}
                    </button>
                  )}
                </div>
                {confirmDisconnect && (
                  <div className="rounded-lg border border-red-500/40 bg-red-500/5 px-4 py-3 text-sm flex flex-wrap items-center gap-3">
                    <span>{t('googleAds.page.disconnectConfirm')}</span>
                    <button type="button" onClick={() => action('disconnect')} className="control-sm bg-red-600 text-white hover:bg-red-700">
                      {t('googleAds.page.disconnect')}
                    </button>
                    <button type="button" onClick={() => setConfirmDisconnect(false)} className="text-xs text-foreground-muted">
                      {tc('actions.cancel')}
                    </button>
                  </div>
                )}
              </div>
            )}
            {canWrite && (!connected || showConnect || status.pendingAccount) && (
              <ConnectPanel
                status={status}
                onChanged={s => {
                  if (s) setStatus(s)
                  else refreshStatus()
                  setShowConnect(false)
                  setBanner({ ok: true, text: t('googleAds.page.connectedToast') })
                }}
              />
            )}
            {!canWrite && !connected && (
              <p className="text-sm text-foreground-muted">{t('googleAds.page.notConnectedNoWrite')}</p>
            )}
            <OwnAppPanel family="google" onChange={refreshStatus} />
          </ConnectionsGear>
        </div>
      </div>


      {!connected && <NotConnectedState provider="Google Ads" onOpen={() => setGearOpen(true)} />}

      {connected && (
        <TabActionsHost>
          <Tabs
            tabs={tabs}
            value={tab}
            onChange={setTab}
            actions={
              <>
                <NewCampaignButton
                  onCreated={reload}
                  resume={resumeDraft}
                  onResumeClosed={() => {
                    const params = new URLSearchParams(searchParams.toString())
                    params.delete('draft')
                    router.replace(`${ap('/admin/google-ads')}?${params.toString()}`, { scroll: false })
                    setReloadKey(k => k + 1)
                  }}
                />
                {canWrite && (
                  <IconButton icon={RefreshCw} label={t('googleAds.page.syncNow')} busy={busy === 'sync'} onClick={() => action('sync')} />
                )}
              </>
            }
          />

          {tab === 'drafts' ? (
            <PageDrafts type="google_ads_campaign">
              <WizardDrafts
                key={reloadKey}
                endpoint="/api/admin/google-ads/campaign-drafts"
                heading={t('googleAds.drafts.heading')}
                icon={<Megaphone className="h-4 w-4" />}
                writeScope="google_ads_campaigns"
                label={d => d.title || t('googleAds.drafts.untitled')}
                detail={d => (d.campaign_type ? codeLabel(t, 'googleAds.enums.campaignType', String(d.campaign_type)) : null)}
                onResume={id => {
                  const params = new URLSearchParams(searchParams.toString())
                  params.set('draft', id)
                  router.replace(`${ap('/admin/google-ads')}?${params.toString()}`, { scroll: false })
                }}
                discardMessage={t('googleAds.drafts.discardMessage')}
              />
            </PageDrafts>
          ) : (
            <>
            <TabActionsPortal>
            <div className="flex items-center gap-2">
              <div className="flex w-fit h-control shrink-0 gap-0.5 p-0.5 bg-surface-elevated border border-border-default rounded-lg">
                {PRESETS.map(n => {
                  const r = lastDays(n)
                  const active = r.from === range.from && r.to === range.to
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setRange(r)}
                      className={`flex shrink-0 items-center whitespace-nowrap px-3 text-xs font-medium rounded-md ${active ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:text-foreground'}`}
                    >
                      {t('googleAds.page.days', { days: n })}
                    </button>
                  )
                })}
              </div>
              <div className="flex shrink-0 items-center gap-2 whitespace-nowrap text-xs text-foreground-muted">
                <DatePicker value={range.from} max={range.to} onChange={v => v && setRange(r => ({ ...r, from: v }))} />
                {t('googleAds.page.rangeTo')}
                <DatePicker value={range.to} min={range.from} onChange={v => v && setRange(r => ({ ...r, to: v }))} />
              </div>
            </div>
            </TabActionsPortal>

            {!hasData && !data && (
              <p className="text-sm text-foreground-muted">{t('googleAds.page.noData')}</p>
            )}

            {loadError ? (
              <p className="[overflow-wrap:anywhere] text-sm text-red-500">{loadError}</p>
            ) : loading && !data ? (
              <GoogleAdsTabLoading tab={tab} />
            ) : data ? (
              <AdsManageProvider currency={currency} onChanged={reload}>
                <TabBody tab={tab} data={data} currency={currency} range={range} />
              </AdsManageProvider>
            ) : null}
            </>
          )}
        </TabActionsHost>
      )}
    </div>
  )
}

function TabBody({ tab, data, currency, range }: { tab: AdsTab; data: any; currency: string; range: { from: string; to: string } }) {
  switch (tab) {
    case 'overview':
      return data.kpis ? <OverviewView d={data} currency={currency} /> : null
    case 'campaigns':
      return <CampaignsView rows={data.campaigns ?? []} currency={currency} range={range} />
    case 'adgroups':
      return <AdGroupsView d={{ adGroups: data.adGroups ?? [], ads: data.ads ?? [] }} currency={currency} />
    case 'keywords':
      return <KeywordsView d={{ keywords: data.keywords ?? [], searchTerms: data.searchTerms ?? [] }} currency={currency} range={range} />
    case 'products':
      return <ProductsView d={{ items: data.items ?? [], bestsellersWithoutImpressions: data.bestsellersWithoutImpressions ?? [] }} currency={currency} range={range} />
    case 'locations':
      return <LocationsView rows={data.locations ?? []} currency={currency} />
    case 'recommendations':
      return <RecommendationsView rows={data.recommendations ?? []} currency={currency} />
    case 'changes':
      return <ChangesView rows={data.changes ?? []} />
    case 'conversions':
      return <ConversionsView d={data} currency={currency} />
    case 'experiments':
      return <ExperimentsView d={data} currency={currency} />
    case 'audiences':
      return <AudiencesView d={data} />
    case 'sync':
      return <SyncView rows={data.log ?? []} />
  }
}
