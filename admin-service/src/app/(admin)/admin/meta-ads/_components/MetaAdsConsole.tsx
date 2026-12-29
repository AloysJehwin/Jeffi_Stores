'use client'

import { ExportButton } from '@/components/admin/export/ExportButton'
import { useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Image as ImageIcon, Megaphone, Pause, Play, Plus, RefreshCw, Send, Unplug, Wallet } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import ConnectionsGear, { NotConnectedState, type ConnectionState } from '@/components/admin/ConnectionsGear'
import MetaAppCard from '@/components/admin/MetaAppCard'
import { ap } from '@/lib/shared/admin-path'
import { oauthNetworkName } from '@/lib/integrations/oauth-networks'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { TrendChart, type SeriesDef } from '@/components/admin/kit/charts'
import { PageHeader } from '@/components/admin/kit/layout'
import { ErrorState } from '@/components/admin/kit/states'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { useActionToast } from '@/components/admin/kit/toast'
import PreviewApply from '@/components/admin/channels/PreviewApply'
import { ChangeHistory, ChannelAlerts, JobRuns } from '@/components/admin/channels/ChannelPanels'
import {
  Badge,
  Empty,
  Kpi,
  RangePresets,
  TabActionsHost,
  TabActionsPortal,
  Section,
  TabAction,
  Tabs,
  api,
  btnGhost,
  btnPrimary,
  change,
  inputCls,
  lastDays,
  pct,
} from '@/components/admin/channels/ui'
import { useStoreKpiFormats, type StoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import type { MadsTab } from '@/lib/meta-ads/console'
import BrandApprovalsPanel from '@/components/admin/channels/BrandApprovalsPanel'
import ChannelProducts from '@/components/admin/channels/ChannelProducts'
import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'
import WizardDrafts from '@/components/admin/drafts/WizardDrafts'
import { ChangeImageDialog, NewAdDialog } from './AdCreativeDialogs'
import { NewCampaignButton } from './CampaignWizard'
import ManageControls from './ManageControls'
import { MetaAdsBodyLoading, MetaAdsTabLoading } from './skeletons'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

// 'products', 'brands' and 'drafts' are rendered here, not loaded from the console API.
type Tab = MadsTab | 'products' | 'brands' | 'drafts'

type T = ReturnType<typeof useTranslations>

const TABS: Tab[] = ['overview', 'campaigns', 'adsets', 'ads', 'breakdowns', 'capi', 'products', 'brands', 'alerts', 'changes', 'runs', 'drafts']
const DATA_TABS = new Set<Tab>(['overview', 'campaigns', 'adsets', 'ads', 'breakdowns', 'capi'])
/** The tabs whose figures follow the period; breakdowns and purchases always cover Meta's last 30 days. */
const RANGED = new Set<Tab>(['overview', 'campaigns', 'adsets', 'ads'])
const ACTIONS = '/api/admin/meta-ads/console/actions'
const ALERT_PARAMS = ['minRoas', 'minSpend', 'days']
const series = (t: T): SeriesDef[] => [
  { key: 'spend', label: t('metaAds.cols.spend'), color: 'rgb(239 68 68)', kind: 'line', axis: 'money', on: true },
  { key: 'value', label: t('metaAds.overview.purchaseValue'), color: 'rgb(16 185 129)', kind: 'line', axis: 'money', on: true },
  { key: 'linkClicks', label: t('metaAds.cols.linkClicks'), color: 'rgb(59 130 246)', kind: 'bar', axis: 'count', on: true },
]
const ERRORS: Record<string, string> = { not_configured: 'notConfigured', bad_state: 'badState', invalid_app_id: 'invalidAppId' }

// Same cases as oauthFailureText, in the reader's language.
function failureText(t: T, name: string, error: string | null) {
  const e = error ?? ''
  // i18n-keys: admin.marketing.metaAds.errors.*
  if (ERRORS[e]) return t('metaAds.errors.failedReason', { name, reason: t(`metaAds.errors.${ERRORS[e]}`) })
  if (!e) return t('metaAds.errors.failed', { name })
  let text = e
  try {
    text = decodeURIComponent(e)
  } catch {}
  return t('metaAds.errors.failedDetail', { name, error: text })
}

export default function MetaAdsConsole() {
  const { when } = useStoreKpiFormats()
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const router = useRouter()
  const sp = useSearchParams()
  const tabParam = sp.get('tab') as Tab | null
  const seesProducts = useHasScope('products:read')
  const tabs = TABS.filter(id => id !== 'products' || seesProducts)
  const [tab, setTabState] = useState<Tab>(tabParam && tabs.includes(tabParam) ? tabParam : 'overview')
  const [status, setStatus] = useState<any>(null)
  const [range, setRange] = useState(() => lastDays(30))
  const [loaded, setLoaded] = useState<{ tab: string; data: any } | null>(null)
  const data = loaded?.tab === tab ? loaded.data : null
  const [error, setError] = useState<string | null>(null)
  const toast = useActionToast()
  const setBanner = useCallback((b: { ok: boolean; text: string } | null) => b && toast.result(b), [toast])
  const [busy, setBusy] = useState<string | null>(null)
  const [gearOpen, setGearOpen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const reload = useCallback(() => setReloadKey(k => k + 1), [])
  const canWrite = useCanWrite('meta_ads')
  const canManage = useCanWrite('meta_ads_campaigns')
  const [newAd, setNewAd] = useState(false)

  const loadStatus = useCallback(async () => {
    const r = await api('/api/admin/meta-ads/connection')
    if (r.ok) setStatus(r.data)
    else setError(r.data.error || t('metaAds.page.loadFailed'))
  }, [t])
  useEffect(() => {
    loadStatus()
  }, [loadStatus])

  useEffect(() => {
    if (sp.get('connect') === '1') setGearOpen(true)
  }, [sp])

  useEffect(() => {
    const c = sp.get('connected')
    if (!c) return
    if (c === '0') setBanner({ ok: false, text: failureText(t, oauthNetworkName(sp.get('provider'), 'Meta Ads'), sp.get('error')) })
    else setBanner({ ok: true, text: t('metaAds.connect.signedIn') })
    if (c === '0' || sp.get('pick')) setGearOpen(true)
    const url = new URL(window.location.href)
    ;['connected', 'provider', 'error', 'pick'].forEach(k => url.searchParams.delete(k))
    window.history.replaceState(null, '', url.toString())
  }, [sp, t])

  useEffect(() => {
    if (!status?.connected || !DATA_TABS.has(tab)) return
    let live = true
    setError(null)
    api(`/api/admin/meta-ads/console?${new URLSearchParams({ tab, ...range })}`).then(r =>
      live && (r.ok ? setLoaded({ tab, data: r.data.data }) : setError(r.data.error || t('metaAds.page.failedToLoad')))
    )
    return () => {
      live = false
    }
  }, [tab, range, status?.connected, reloadKey, t])

  function setTab(next: Tab) {
    setTabState(next)
    // The product list's filters are in the address too; to another tab they say something else.
    const params = new URLSearchParams(tab === 'products' || next === 'products' ? '' : sp.toString())
    params.set('tab', next)
    router.push(`${ap('/admin/meta-ads')}?${params.toString()}`, { scroll: false })
  }

  async function run(kind: 'sync' | 'capi') {
    setBusy(kind)
    setBanner(null)
    const r = await api('/api/admin/meta-ads/console/sync', { method: 'POST', json: { kind } })
    setBusy(null)
    setBanner(
      !r.ok
        ? { ok: false, text: r.data.error || tc('status.failed') }
        : {
            ok: r.data.status !== 'error',
            text:
              r.data.status === 'success'
                ? kind === 'capi'
                  ? t('metaAds.page.sentPurchases', { count: String(r.data.counts?.sent ?? 0) })
                  : t('metaAds.page.synced')
                : t('metaAds.page.problems', { problems: (r.data.errors ?? []).map((e: any) => `${e.step}: ${e.message}`).join('; ') }),
          }
    )
    reload()
  }

  const onConnChanged = (msg?: string) => {
    if (msg) setBanner({ ok: true, text: msg })
    loadStatus()
    reload()
  }
  const state: ConnectionState = status?.connected ? 'connected' : status?.pending ? 'pending' : 'none'

  return (
    <div className="space-y-5 max-md:space-y-4">
      <PageHeader
        // i18n-ignore
        title="Meta Ads"
        description={t('metaAds.page.description')}
        actions={
          <div data-tour="metaAds.connect">
          <ConnectionsGear title={t('metaAds.connect.gearTitle')} scope="meta_ads" state={state} open={gearOpen} onOpenChange={setGearOpen}>
            {status ? (
              <ConnectPanel status={status} canWrite={canWrite} onChanged={onConnChanged} />
            ) : error ? (
              <p className="[overflow-wrap:anywhere] text-sm text-foreground-muted">{error}</p>
            ) : (
              <LoadingLines lines={3} />
            )}
          </ConnectionsGear>
          </div>
        }
      />

      {!status ? (
        error ? <ErrorState body={error} /> : <MetaAdsBodyLoading tab={tab} ranged={RANGED.has(tab)} />
      ) : !status.connected ? (
        <>
          <div data-tour="metaAds.notConnected"><NotConnectedState provider="Meta Ads" onOpen={() => setGearOpen(true)} /></div>
          {seesProducts && <ChannelProducts channel="meta_ads" tab="products" />}
        </>
      ) : (
        <TabActionsHost>
          <div className="space-y-1">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="flex-1 basis-40 min-w-0 truncate text-xs text-foreground-muted" title={`${status.adAccountName} (${status.adAccountId})`}>
                {status.adAccountName} ({status.adAccountId}) ·{' '}
                {status.connectedVia === 'manual' ? t('metaAds.connect.systemToken') : t('metaAds.connect.viaSignIn')}
              </span>
            </div>
            {status.tokenExpiresAt && (
              <p className="text-xs text-foreground-muted">{t('metaAds.connect.signInValidUntil', { date: when(status.tokenExpiresAt) })}</p>
            )}
          </div>
          {/* i18n-keys: admin.marketing.metaAds.tabs.* */}
          <div data-tour="metaAds.tabs">
          <Tabs
            tabs={tabs.map(id => ({ id, label: id === 'drafts' ? <DraftsTabLabel type="meta_ads_campaign" label={t('metaAds.tabs.drafts')} /> : t(`metaAds.tabs.${id}`) }))}
            value={tab}
            onChange={setTab}
            actions={
              <>
                <span data-tour="metaAds.new" className="inline-flex">
                <NewCampaignButton
                  onCreated={() => {
                    setBanner({ ok: true, text: t('metaAds.wizard.created') })
                    reload()
                  }}
                  resume={sp.get('draft')}
                  onResumeClosed={() => {
                    const params = new URLSearchParams(sp.toString())
                    params.delete('draft')
                    router.replace(`${ap('/admin/meta-ads')}?${params.toString()}`, { scroll: false })
                    reload()
                  }}
                />
                </span>
                {canManage && tab === 'ads' && <TabAction icon={<Plus className="w-4 h-4" />} label={t('metaAds.page.newAd')} onClick={() => setNewAd(true)} />}
                {canWrite && (
                  <>
                    <IconButton icon={RefreshCw} label={t('metaAds.page.syncNow')} busy={busy === 'sync'} onClick={() => run('sync')} />
                    <IconButton icon={Send} label={t('metaAds.page.sendPurchases')} busy={busy === 'capi'} onClick={() => run('capi')} />
                  </>
                )}
              </>
            }
          />
          </div>
          {RANGED.has(tab) && (
            <TabActionsPortal>
              <div className="shrink-0">
                <RangePresets value={range} onChange={setRange} />
              </div>
            </TabActionsPortal>
          )}
          {newAd && canManage && (
            <NewAdDialog
              onClose={() => setNewAd(false)}
              onDone={() => {
                setBanner({ ok: true, text: t('metaAds.page.adCreated') })
                reload()
              }}
            />
          )}
          {tab === 'products' ? (
            <ChannelProducts channel="meta_ads" tab="products" />
          ) : tab === 'brands' ? (
            <BrandApprovalsPanel channel="meta_ads" />
          ) : tab === 'drafts' ? (
            <PageDrafts type="meta_ads_campaign">
              <WizardDrafts
                key={reloadKey}
                endpoint="/api/admin/meta-ads/campaign-drafts"
                heading={t('metaAds.drafts.heading')}
                icon={<Megaphone className="h-4 w-4" />}
                writeScope="meta_ads_campaigns"
                label={d => d.title || t('metaAds.drafts.untitled')}
                // i18n-keys: admin.marketing.metaAds.wizard.objective.*
                detail={d => (d.objective ? t(`metaAds.wizard.objective.${String(d.objective)}`) : null)}
                onResume={id => {
                  const params = new URLSearchParams(sp.toString())
                  params.set('draft', id)
                  router.replace(`${ap('/admin/meta-ads')}?${params.toString()}`, { scroll: false })
                }}
                discardMessage={t('metaAds.drafts.discardMessage')}
              />
            </PageDrafts>
          ) : error ? (
            <ErrorState body={error} />
          ) : DATA_TABS.has(tab) && !data ? (
            <MetaAdsTabLoading tab={tab} />
          ) : (
            <div data-tour="metaAds.report">
            <Body
              tab={tab}
              d={data}
              status={status}
              range={range}
              onChanged={() => {
                reload()
                loadStatus()
              }}
            />
            </div>
          )}
        </TabActionsHost>
      )}
    </div>
  )
}

const CONNECT_URL = '/api/admin/integrations/meta-ads/connect'

function ConnectPanel({
  status,
  canWrite,
  onChanged,
}: {
  status: any
  canWrite: boolean
  onChanged: (msg?: string) => void
}) {
  const { when } = useStoreKpiFormats()
  const t = useTranslations('admin.marketing')
  const [manual, setManual] = useState({ accessToken: '', adAccountId: '' })
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const oauthOk = !!status.oauth?.enabled

  const post = async (body: Record<string, string>, done?: string) => {
    setMsg(null)
    setBusy(true)
    const r = await api('/api/admin/meta-ads/connection', { method: 'POST', json: body })
    setBusy(false)
    if (r.ok) onChanged(done)
    else setMsg(r.data.error || t('metaAds.connect.connectFailed'))
  }
  const disconnect = async () => {
    setBusy(true)
    await api('/api/admin/meta-ads/connection', { method: 'DELETE' })
    setBusy(false)
    onChanged(t('metaAds.connect.disconnected'))
  }

  return (
    <div className="space-y-5 max-md:space-y-4">
      {status.connected && (
        <div className="rounded-xl border border-border-default p-4 space-y-1">
          <p className="text-sm font-medium text-foreground">
            {status.adAccountName} <span className="text-foreground-muted">({status.adAccountId})</span>
          </p>
          <p className="text-xs text-foreground-muted">
            {status.connectedVia === 'manual' ? t('metaAds.connect.systemTokenByHand') : t('metaAds.connect.viaSignIn')}
            {status.tokenExpiresAt ? ` · ${t('metaAds.connect.validUntil', { date: when(status.tokenExpiresAt) })}` : ''}
            {` · ${status.pixelId != null ? t('metaAds.connect.pixel', { pixel: String(status.pixelId) }) : t('metaAds.connect.pixelNotSet')}`}
          </p>
          {canWrite && (
            <button type="button" className={`${btnGhost} mt-2 text-red-600`} disabled={busy} onClick={disconnect}>
              <Unplug className="w-4 h-4" /> {t('metaAds.connect.disconnect')}
            </button>
          )}
        </div>
      )}

      {status.pending && (
        <div className="space-y-2">
          <p className="text-sm">{t('metaAds.connect.chooseAccount')}</p>
          {status.accountError && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{status.accountError}</p>}
          {!status.accounts.length && !status.accountError && (
            <p className="text-sm text-foreground-muted">{t('metaAds.connect.noAccounts')}</p>
          )}
          {status.accounts.map((a: any) => (
            <button
              key={a.id}
              type="button"
              className={`${btnGhost} w-full justify-between`}
              disabled={!canWrite || busy}
              onClick={() => post({ adAccountId: a.id }, t('metaAds.connect.connected'))}
            >
              <span className="min-w-0 truncate" title={a.name}>{a.name}</span>
              <span className="shrink-0 text-xs text-foreground-muted">
                {a.id} · {a.currency}
              </span>
            </button>
          ))}
          {canWrite && (
            <button type="button" className="text-xs underline" disabled={busy} onClick={disconnect}>
              {t('metaAds.connect.startOver')}
            </button>
          )}
        </div>
      )}

      {canWrite && !status.pending && (
        <div className="space-y-4">
          <div className="space-y-1">
            <a
              className={`${btnPrimary} ${oauthOk ? '' : 'pointer-events-none opacity-50'}`}
              href={oauthOk ? CONNECT_URL : undefined}
              aria-disabled={!oauthOk}
            >
              {status.connected ? t('metaAds.connect.signInDifferent') : t('metaAds.connect.withFacebook')}
            </a>
            {!oauthOk && (
              <p className="text-xs text-foreground-muted">
                {t.rich('metaAds.connect.notSetUp', { code: c => <code dir="ltr" className="break-all">{c}</code>, uri: status.oauth?.redirectUri ?? '' })}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3 items-end">
              <label className="text-xs text-foreground-muted md:col-span-2">
                <span className="block">{t('metaAds.connect.tokenLabel')}</span>
                <input
                  className={inputCls}
                  type="password"
                  autoComplete="off"
                  value={manual.accessToken}
                  onChange={e => setManual(m => ({ ...m, accessToken: e.target.value }))}
                />
              </label>
              <label className="text-xs text-foreground-muted">
                <span className="block">{t('metaAds.connect.accountId')}</span>
                <input
                  className={inputCls}
                  // i18n-ignore
                  placeholder="act_123..."
                  value={manual.adAccountId}
                  onChange={e => setManual(m => ({ ...m, adAccountId: e.target.value.trim() }))}
                />
              </label>
            </div>
            <button
              type="button"
              className={btnPrimary}
              disabled={busy || !manual.accessToken || !manual.adAccountId}
              onClick={() => post(manual, t('metaAds.connect.connected'))}
            >
              {t('metaAds.connect.connect')}
            </button>
          </div>
        </div>
      )}
      {!canWrite && !status.connected && (
        <p className="text-sm text-foreground-muted">{t('metaAds.connect.readOnly')}</p>
      )}
      {msg && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{msg}</p>}
      {canWrite && !status.oauth?.platformOwner && <MetaAppCard own={!!status.oauth?.ownApp} canWrite={canWrite} onChanged={() => onChanged()} />}
    </div>
  )
}

const statusTone = (s: string | null) =>
  s === 'ACTIVE'
    ? 'green'
    : s === 'PAUSED' || s === 'CAMPAIGN_PAUSED' || s === 'ADSET_PAUSED'
      ? 'amber'
      : s === 'DISAPPROVED'
        ? 'red'
        : 'muted'
const kpiCols = (t: T, { money, price, count }: Pick<StoreKpiFormats, 'money' | 'price' | 'count'>) => [
  { key: 'spend', label: t('metaAds.cols.spend'), num: true, render: (r: any) => money(r.spend), sort: (r: any) => r.spend },
  {
    key: 'purchases',
    label: t('metaAds.cols.purchases'),
    num: true,
    render: (r: any) => count(r.purchases),
    sort: (r: any) => r.purchases,
  },
  { key: 'value', label: t('metaAds.cols.value'), num: true, render: (r: any) => money(r.value), sort: (r: any) => r.value },
  {
    key: 'roas',
    label: t('metaAds.cols.roas'),
    num: true,
    render: (r: any) => (r.roas == null ? '-' : `${r.roas.toFixed(2)}x`),
    sort: (r: any) => r.roas ?? 0,
  },
  {
    key: 'cpa',
    label: t('metaAds.cols.costPerPurchase'),
    num: true,
    render: (r: any) => price(r.cpa),
    sort: (r: any) => r.cpa ?? 1e12,
  },
  {
    key: 'clicks',
    label: t('metaAds.cols.linkClicks'),
    num: true,
    render: (r: any) => count(r.linkClicks),
    sort: (r: any) => r.linkClicks,
  },
  { key: 'ctr', label: t('metaAds.cols.ctr'), num: true, render: (r: any) => pct(r.ctr, 2), sort: (r: any) => r.ctr ?? 0 },
]

function Body({ tab, d, status, range, onChanged }: { tab: MadsTab; d: any; status: any; range: { from: string; to: string }; onChanged: () => void }) {
  const { money, price, count } = useStoreKpiFormats()
  const t = useTranslations('admin.marketing')
  const canManage = useCanWrite('meta_ads_campaigns')
  const [pending, setPending] = useState<Record<string, unknown> | null>(null)
  const [imageAd, setImageAd] = useState<{ id: string; name: string; thumbnail: string | null } | null>(null)
  const dialog = pending && (
    <PreviewApply
      writeScope="meta_ads_campaigns:write"
      endpoint={ACTIONS}
      payload={pending}
      onClose={() => setPending(null)}
      onDone={onChanged}
    />
  )
  switch (tab) {
    case 'overview': {
      const k = d.kpis
      const p = d.previous
      return (
        <div className="space-y-5 max-md:space-y-4">
          <WidgetArea area="meta_ads.console.kpis" period={range}>
            <Kpi label={t('metaAds.cols.spend')} value={money(k.spend)} delta={change(k.spend, p.spend)} invert />
            <Kpi
              label={t('metaAds.overview.purchasesMeta')}
              value={count(k.purchases)}
              delta={change(k.purchases, p.purchases)}
              sub={money(k.value)}
            />
            <Kpi label={t('metaAds.overview.roasMeta')} value={k.roas == null ? '-' : `${k.roas.toFixed(2)}x`} />
            <Kpi
              label={t('metaAds.overview.trueRoas')}
              value={d.trueRoas == null ? '-' : `${d.trueRoas.toFixed(2)}x`}
              sub={t('metaAds.overview.trueRoasSub', { orders: count(d.ours.orders), revenue: money(d.ours.revenue) })}
              highlight
            />
            <Kpi label={t('metaAds.overview.reach')} value={count(k.reach)} sub={t('metaAds.overview.impressionsSub', { impressions: count(k.impressions) })} />
            <Kpi label={t('metaAds.cols.costPerPurchase')} value={price(k.cpa)} sub={t('metaAds.overview.cpcSub', { cpc: money(k.cpc, 2) })} />
          </WidgetArea>
          <WidgetArea area="meta_ads.console.trend" period={range} kind="blocks" cols={1}>
          <Section title={t('metaAds.overview.byDay')}>
            {d.daily.length ? (
              <TrendChart
                points={d.daily.map((x: any) => ({
                  label: x.date,
                  spend: x.spend,
                  value: x.value,
                  linkClicks: x.linkClicks,
                }))}
                series={series(t)}
                ariaLabel={t('metaAds.overview.chartLabel')}
              />
            ) : (
              <Empty msg={t('metaAds.overview.noData')} />
            )}
          </Section>
          </WidgetArea>
          <p className="text-xs text-foreground-muted">{t('metaAds.overview.trueRoasNote')}</p>
        </div>
      )
    }
    case 'campaigns':
    case 'adsets':
    case 'ads': {
      const level = tab === 'campaigns' ? 'campaign' : tab === 'adsets' ? 'adset' : 'ad'
      return (
        // i18n-keys: admin.marketing.metaAds.tabs.*
        <Section title={t(`metaAds.tabs.${tab}`)} action={<ExportButton exportKey={`meta-ads.${tab}`} range={range} />}>
          <Table
            rows={d.rows}
            rowKey={(r: any) => r.id}
            empty={t('metaAds.list.empty')}
            cols={[
              {
                key: 'name',
                wrap: true,
                label: t('metaAds.cols.name'),
                render: (r: any) => (
                  <span className="flex items-center gap-2">
                    {r.thumbnail && <img src={r.thumbnail} alt="" className="w-8 h-8 shrink-0 rounded object-cover" />}
                    {r.name}
                  </span>
                ),
              },
              {
                key: 'status',
                label: t('metaAds.cols.status'),
                render: (r: any) => <Badge tone={statusTone(r.effective ?? r.status)}>{r.effective ?? r.status}</Badge>,
              },
              ...(level === 'campaign'
                ? [
                    {
                      key: 'sourcePost',
                      label: t('metaAds.cols.sourcePost'),
                      render: (r: any) =>
                        r.sourcePost ? (
                          r.sourcePost.permalink ? (
                            <a className="underline text-xs" href={r.sourcePost.permalink} target="_blank" rel="noreferrer" title={r.sourcePost.caption ?? undefined}>
                              {r.sourcePost.platform === 'fb' ? 'Facebook' : 'Instagram'}
                            </a>
                          ) : (
                            <span className="text-xs">{r.sourcePost.platform === 'fb' ? 'Facebook' : 'Instagram'}</span>
                          )
                        ) : (
                          '-'
                        ),
                    },
                  ]
                : []),
              ...(level !== 'ad'
                ? [{ key: 'budget', label: t('metaAds.cols.dailyBudget'), num: true, render: (r: any) => price(r.dailyBudget) }]
                : []),
              ...kpiCols(t, { money, price, count }),
              ...(canManage
                ? [
                    {
                      key: 'act',
                      label: '',
                      render: (r: any) => (
                        <span className="flex flex-wrap items-center justify-end gap-1 text-xs">
                          <IconButton
                            icon={r.status === 'ACTIVE' ? Pause : Play}
                            label={r.status === 'ACTIVE' ? t('metaAds.actions.pause') : t('metaAds.actions.activate')}
                            size="sm"
                            onClick={() =>
                              setPending({
                                action: 'status',
                                level,
                                id: r.id,
                                status: r.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE',
                              })
                            }
                          />
                          {level === 'ad' && (
                            <IconButton icon={ImageIcon} label={t('metaAds.actions.changeImage')} size="sm" onClick={() => setImageAd({ id: r.id, name: r.name, thumbnail: r.thumbnail })} />
                          )}
                          {level !== 'ad' && r.dailyBudget != null && (
                            <BudgetEdit
                              current={Number(r.dailyBudget)}
                              onSubmit={(v: number) => setPending({ action: 'budget', level, id: r.id, dailyBudget: v })}
                            />
                          )}
                          <ManageControls level={level} row={r} onPending={setPending} />
                        </span>
                      ),
                    },
                  ]
                : []),
            ]}
          />
          {dialog}
          {imageAd && <ChangeImageDialog ad={imageAd} onClose={() => setImageAd(null)} onDone={onChanged} />}
        </Section>
      )
    }
    case 'breakdowns': {
      const titles: Record<string, string> = { age_gender: t('metaAds.breakdowns.ageGender'), placement: t('metaAds.breakdowns.placement'), region: t('metaAds.breakdowns.region') }
      return (
        <div className="space-y-5 max-md:space-y-4">
          {Object.keys(titles).map(dim => (
            <Section key={dim} title={t('metaAds.breakdowns.title', { breakdown: titles[dim] })}>
              <Table
                rows={d.breakdowns[dim] ?? []}
                rowKey={(r: any) => r.key}
                empty={t('metaAds.breakdowns.empty')}
                cols={[{ key: 'key', label: titles[dim], render: (r: any) => r.key }, ...kpiCols(t, { money, price, count })]}
              />
            </Section>
          ))}
        </div>
      )
    }
    case 'capi':
      return <CapiView d={d} status={status} onChanged={onChanged} />
    case 'alerts':
      // i18n-keys: admin.marketing.metaAds.alertParams.*
      return <ChannelAlerts channel="meta_ads" params={Object.fromEntries(ALERT_PARAMS.map(k => [k, t(`metaAds.alertParams.${k}`)]))} />
    case 'changes':
      return <ChangeHistory channel="meta_ads" />
    case 'runs':
      return <JobRuns channel="meta_ads" labels={{ sync: t('metaAds.runs.sync'), capi: t('metaAds.runs.capi') }} />
  }
}

function CapiView({ d, status, onChanged }: { d: any; status: any; onChanged: () => void }) {
  const { money, count, when } = useStoreKpiFormats()
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  // i18n-keys: admin.marketing.metaAds.capi.status.*
  const sendState = (s: string) => (t.has(`metaAds.capi.status.${s}`) ? t(`metaAds.capi.status.${s}`) : s)
  const canWrite = useCanWrite('meta_ads')
  const [pixel, setPixel] = useState(status.pixelId ?? '')
  const [token, setToken] = useState('')
  const toast = useActionToast()
  const c = d.counts ?? {}
  const keys = d.matchedKeys ?? {}
  const sent = Number(c.sent ?? 0)
  return (
    <div className="space-y-5 max-md:space-y-4">
      {/* The send counts are the last 30 days, whatever range the reports have. */}
      <WidgetArea area="meta_ads.console.kpis_2" period={lastDays(30)}>
        <Kpi label={t('metaAds.capi.sent30')} value={count(sent)} highlight />
        <Kpi label={t('metaAds.capi.failed')} value={count(Number(c.failed ?? 0))} />
        <Kpi
          label={t('metaAds.capi.notSent')}
          value={count(Number(c.skipped ?? 0))}
          sub={t('metaAds.capi.notSentSub')}
        />
        <Kpi
          label={t('metaAds.capi.withContact')}
          value={pct(sent ? Math.max(keys.em ?? 0, keys.ph ?? 0) / sent : null, 0)}
          sub={t('metaAds.capi.betterMatching')}
        />
        <Kpi label={t('metaAds.capi.withClickId')} value={pct(sent ? (keys.fbc ?? 0) / sent : null, 0)} />
        <Kpi label={t('metaAds.capi.lastSent')} value={c.last_sent ? when(c.last_sent) : '-'} />
      </WidgetArea>
      <Section title={t('metaAds.capi.setup')}>
        <p className="text-xs text-foreground-muted mb-3">{t('metaAds.capi.setupNote')}</p>
        {canWrite ? (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3 items-end">
            <label className="text-xs text-foreground-muted">
              <span className="block">{t('metaAds.capi.pixelId')}</span>
              <input className={inputCls} value={pixel} onChange={e => setPixel(e.target.value.trim())} />
            </label>
            <label className="text-xs text-foreground-muted">
              <span className="block">{status.capiToken ? t('metaAds.capi.tokenSet') : t('metaAds.capi.tokenOptional')}</span>
              <input className={inputCls} type="password" value={token} onChange={e => setToken(e.target.value)} />
            </label>
            <button
              type="button"
              className={btnPrimary}
              onClick={async () => {
                const r = await api('/api/admin/meta-ads/connection', {
                  method: 'POST',
                  json: { pixelId: pixel || null, ...(token ? { capiToken: token } : {}) },
                })
                toast.result({ ok: r.ok, text: r.ok ? t('metaAds.capi.saved') : r.data.error || t('metaAds.capi.saveFailed') })
                if (r.ok) onChanged()
              }}
            >
              {tc('actions.save')}
            </button>
          </div>
        ) : (
          <p className="text-sm">{t('metaAds.capi.pixelValue', { pixel: String(status.pixelId ?? t('metaAds.capi.notSet')) })}</p>
        )}
      </Section>
      <Section title={t('metaAds.capi.recent')}>
        <Table
          rows={d.recent ?? []}
          rowKey={(r: any) => `${r.order_id}:${r.event_name}`}
          empty={t('metaAds.capi.empty')}
          cols={[
            { key: 'when', label: t('metaAds.cols.when'), render: (r: any) => when(r.sent_at ?? r.created_at) },
            { key: 'order', label: t('metaAds.cols.order'), render: (r: any) => r.order_number ?? r.order_id },
            { key: 'value', label: t('metaAds.cols.value'), num: true, render: (r: any) => money(Number(r.value), 2) },
            { key: 'keys', label: t('metaAds.cols.matchedOn'), render: (r: any) => (r.matched_keys ?? []).join(', ') || '-' },
            {
              key: 'status',
              label: t('metaAds.cols.status'),
              render: (r: any) => (
                <span title={r.error ?? undefined}>
                  <Badge tone={r.status === 'sent' ? 'green' : r.status === 'failed' ? 'red' : 'muted'}>
                    {sendState(r.status)}
                  </Badge>
                </span>
              ),
            },
          ]}
        />
      </Section>
    </div>
  )
}

function BudgetEdit({ current, onSubmit }: { current: number; onSubmit: (v: number) => void }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const [editing, setEditing] = useState(false)
  const [v, setV] = useState(String(current))
  if (!editing) {
    return <IconButton icon={Wallet} label={t('metaAds.budget.change')} size="sm" onClick={() => { setV(String(current)); setEditing(true) }} />
  }
  return (
    <span className="inline-flex flex-wrap gap-1 items-center">
      <input
        className={`${inputCls} !w-24`}
        type="number"
        min={0}
        value={v}
        aria-label={t('metaAds.budget.new')}
        onChange={e => setV(e.target.value)}
      />
      <button
        type="button"
        className="text-xs underline"
        onClick={() => {
          setEditing(false)
          if (Number(v) > 0) onSubmit(Number(v))
        }}
      >
        {t('metaAds.budget.preview')}
      </button>
      <button type="button" className="text-xs text-foreground-muted" onClick={() => setEditing(false)}>
        {tc('actions.cancel')}
      </button>
    </span>
  )
}
