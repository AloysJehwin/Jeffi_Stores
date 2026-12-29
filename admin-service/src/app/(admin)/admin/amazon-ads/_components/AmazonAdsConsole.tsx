'use client'

import { ExportButton } from '@/components/admin/export/ExportButton'
import { useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { codeLabel } from '@/lib/i18n/code-label'
import { Pause, Play, RefreshCw, Unplug } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import ConnectionsGear, { NotConnectedState, type ConnectionState } from '@/components/admin/ConnectionsGear'
import { ap } from '@/lib/shared/admin-path'
import { oauthNetworkName } from '@/lib/integrations/oauth-networks'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { TrendChart, type SeriesDef } from '@/components/admin/kit/charts'
import { PageHeader } from '@/components/admin/kit/layout'
import { ErrorState } from '@/components/admin/kit/states'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { useActionToast } from '@/components/admin/kit/toast'
import PreviewApply from '@/components/admin/channels/PreviewApply'
import OwnAppPanel from '@/components/admin/integrations/OwnAppPanel'
import { ChangeHistory, ChannelAlerts, JobRuns } from '@/components/admin/channels/ChannelPanels'
import {
  Badge,
  Empty,
  Kpi,
  RangePresets,
  TabActionsHost,
  TabActionsPortal,
  Section,
  Tabs,
  api,
  btnGhost,
  btnPrimary,
  change,
  count,
  inputCls,
  lastDays,
  money,
  pct,
} from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import type { AadsTab } from '@/lib/amazon-ads/console'
import { AmazonAdsBodyLoading, AmazonAdsTabLoading } from './skeletons'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

type T = ReturnType<typeof useTranslations>

const TABS: AadsTab[] = ['overview', 'campaigns', 'keywords', 'searchterms', 'products', 'alerts', 'changes', 'runs']
const DATA_TABS = new Set<AadsTab>(['overview', 'campaigns', 'keywords', 'searchterms', 'products'])
const ACTIONS = '/api/admin/amazon-ads/console/actions'
const ALERT_PARAMS = ['maxAcos', 'minSpend', 'days', 'minClicks', 'hours']

const series = (t: T): SeriesDef[] => [
  { key: 'cost', label: t('amazonAds.cols.spend'), color: 'rgb(239 68 68)', kind: 'line', axis: 'money', on: true },
  { key: 'sales', label: t('amazonAds.overview.adSales'), color: 'rgb(16 185 129)', kind: 'line', axis: 'money', on: true },
  { key: 'clicks', label: t('amazonAds.cols.clicks'), color: 'rgb(59 130 246)', kind: 'bar', axis: 'count', on: true },
]

const ERRORS: Record<string, string> = { not_configured: 'notConfigured', bad_state: 'badState', missing_params: 'missingParams' }

// Same cases as oauthFailureText, in the reader's language.
function failureText(t: T, name: string, error: string | null) {
  const e = error ?? ''
  // i18n-keys: admin.marketing.amazonAds.errors.*
  if (ERRORS[e]) return t('amazonAds.errors.failedReason', { name, reason: t(`amazonAds.errors.${ERRORS[e]}`) })
  if (!e) return t('amazonAds.errors.failed', { name })
  let text = e
  try {
    text = decodeURIComponent(e)
  } catch {}
  return t('amazonAds.errors.failedDetail', { name, error: text })
}

export default function AmazonAdsConsole() {
  const t = useTranslations('admin.marketing')
  const router = useRouter()
  const sp = useSearchParams()
  const tabParam = sp.get('tab') as AadsTab | null
  const [tab, setTabState] = useState<AadsTab>(tabParam && TABS.includes(tabParam) ? tabParam : 'overview')
  const [status, setStatus] = useState<any>(null)
  const [range, setRange] = useState(() => lastDays(30, 1))
  const [loaded, setLoaded] = useState<{ tab: string; data: any } | null>(null)
  const data = loaded?.tab === tab ? loaded.data : null
  const [error, setError] = useState<string | null>(null)
  const toast = useActionToast()
  const setBanner = useCallback((b: { ok: boolean; text: string } | null) => b && toast.result(b), [toast])
  const [busy, setBusy] = useState<string | null>(null)
  const [gearOpen, setGearOpen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const reload = useCallback(() => setReloadKey(k => k + 1), [])
  const canWrite = useCanWrite('amazon_ads')

  const loadStatus = useCallback(async () => {
    const r = await api('/api/admin/amazon-ads/connection')
    if (r.ok) setStatus(r.data)
    else setError(r.data.error || t('amazonAds.page.loadFailed'))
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
    if (c === '0') setBanner({ ok: false, text: failureText(t, oauthNetworkName(sp.get('provider'), 'Amazon Ads'), sp.get('error')) })
    else setBanner({ ok: true, text: t('amazonAds.connect.signedIn') })
    if (c === '0' || sp.get('pick')) setGearOpen(true)
    const url = new URL(window.location.href)
    ;['connected', 'provider', 'error', 'pick'].forEach(k => url.searchParams.delete(k))
    window.history.replaceState(null, '', url.toString())
  }, [sp, t])

  useEffect(() => {
    if (!status?.connected || !DATA_TABS.has(tab)) return
    let live = true
    setError(null)
    api(`/api/admin/amazon-ads/console?${new URLSearchParams({ tab, ...range })}`).then(r =>
      live && (r.ok ? setLoaded({ tab, data: r.data.data }) : setError(r.data.error || t('amazonAds.page.failedToLoad')))
    )
    return () => {
      live = false
    }
  }, [tab, range, status?.connected, reloadKey, t])

  function setTab(next: AadsTab) {
    setTabState(next)
    const params = new URLSearchParams(sp.toString())
    params.set('tab', next)
    router.push(`${ap('/admin/amazon-ads')}?${params.toString()}`, { scroll: false })
  }

  async function sync() {
    setBusy('sync')
    setBanner(null)
    const r = await api('/api/admin/amazon-ads/console/sync', { method: 'POST' })
    setBusy(null)
    setBanner(
      !r.ok
        ? { ok: false, text: r.data.error || t('amazonAds.page.syncFailed') }
        : {
            ok: r.data.status !== 'error',
            text:
              r.data.status === 'success'
                ? t('amazonAds.page.synced')
                : t('amazonAds.page.syncedWithProblems', { problems: (r.data.errors ?? []).map((e: any) => `${e.step}: ${e.message}`).join('; ') }),
          }
    )
    reload()
  }

  const onChanged = (msg?: string) => {
    if (msg) setBanner({ ok: true, text: msg })
    loadStatus()
    reload()
  }
  const state: ConnectionState = status?.connected ? 'connected' : status?.pending ? 'pending' : 'none'

  return (
    <div className="space-y-5 max-md:space-y-4">
      <PageHeader
        // i18n-ignore
        title="Amazon Ads"
        description={t('amazonAds.page.description')}
        actions={
          <div data-tour="amazonAds.connect">
          <ConnectionsGear title={t('amazonAds.connect.gearTitle')} scope="amazon_ads" state={state} open={gearOpen} onOpenChange={setGearOpen}>
            {status ? (
              <ConnectPanel status={status} canWrite={canWrite} onChanged={onChanged} />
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
        error ? <ErrorState body={error} /> : <AmazonAdsBodyLoading tab={tab} ranged={DATA_TABS.has(tab)} />
      ) : !status.connected ? (
        <div data-tour="amazonAds.notConnected"><NotConnectedState provider="Amazon Ads" onOpen={() => setGearOpen(true)} /></div>
      ) : (
        <TabActionsHost>
          <div className="flex items-center gap-3 flex-wrap">
            <span className="flex-1 basis-40 min-w-0 truncate text-xs text-foreground-muted" title={`${status.profileName} (${status.countryCode})`}>
              {status.profileName} ({status.countryCode}) ·{' '}
              {status.connectedVia === 'manual' ? t('amazonAds.connect.viaManual') : t('amazonAds.connect.viaSignIn')}
            </span>
          </div>
          {/* i18n-keys: admin.marketing.amazonAds.tabs.* */}
          <div data-tour="amazonAds.tabs">
          <Tabs
            tabs={TABS.map(id => ({ id, label: t(`amazonAds.tabs.${id}`) }))}
            value={tab}
            onChange={setTab}
            actions={canWrite && <span data-tour="amazonAds.sync" className="inline-flex"><IconButton icon={RefreshCw} label={t('amazonAds.page.syncNow')} busy={busy === 'sync'} onClick={sync} /></span>}
          />
          </div>
          {DATA_TABS.has(tab) && (
            <TabActionsPortal>
              <div className="shrink-0">
                <RangePresets value={range} onChange={setRange} endOffset={1} />
              </div>
            </TabActionsPortal>
          )}
          {error ? (
            <ErrorState body={error} />
          ) : DATA_TABS.has(tab) && !data ? (
            <AmazonAdsTabLoading tab={tab} />
          ) : (
            <div data-tour="amazonAds.report"><Body tab={tab} d={data} range={range} onChanged={reload} /></div>
          )}
        </TabActionsHost>
      )}
    </div>
  )
}

const CONNECT_URL = '/api/admin/integrations/amazon-ads/connect'

function ConnectPanel({
  status,
  canWrite,
  onChanged,
}: {
  status: any
  canWrite: boolean
  onChanged: (msg?: string) => void
}) {
  const t = useTranslations('admin.marketing')
  const [manual, setManual] = useState({ clientId: '', clientSecret: '', refreshToken: '', profileId: '' })
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const envReady = !!status.oauth?.enabled
  const needApp = !status.envReady

  const post = async (body: Record<string, string>, done?: string) => {
    setMsg(null)
    setBusy(true)
    const r = await api('/api/admin/amazon-ads/connection', { method: 'POST', json: body })
    setBusy(false)
    if (r.ok) onChanged(done)
    else setMsg(r.data.error || t('amazonAds.connect.connectFailed'))
  }
  const disconnect = async () => {
    setBusy(true)
    await api('/api/admin/amazon-ads/connection', { method: 'DELETE' })
    setBusy(false)
    onChanged(t('amazonAds.connect.disconnected'))
  }
  const manualBody = () => {
    const b: Record<string, string> = { refreshToken: manual.refreshToken.trim() }
    if (manual.clientId.trim()) Object.assign(b, { clientId: manual.clientId.trim(), clientSecret: manual.clientSecret.trim() })
    if (manual.profileId) b.profileId = manual.profileId
    return b
  }
  const appOk = needApp ? !!(manual.clientId.trim() && manual.clientSecret.trim()) : !manual.clientId.trim() === !manual.clientSecret.trim()

  return (
    <div className="space-y-5 max-md:space-y-4">
      {status.connected && (
        <div className="rounded-xl border border-border-default p-4 space-y-1">
          <p className="text-sm font-medium text-foreground">
            {status.profileName} <span className="text-foreground-muted">({status.countryCode})</span>
          </p>
          <p className="text-xs text-foreground-muted break-words">
            {t(status.ownApp ? 'amazonAds.connect.profileOwnApp' : 'amazonAds.connect.profilePlatformApp', {
              id: String(status.profileId),
              via: status.connectedVia === 'manual' ? t('amazonAds.connect.viaManual') : t('amazonAds.connect.viaSignIn'),
              clientId: String(status.clientId ?? ''),
            })}
          </p>
          {canWrite && (
            <button type="button" className={`${btnGhost} mt-2 text-red-600`} disabled={busy} onClick={disconnect}>
              <Unplug className="w-4 h-4" /> {t('amazonAds.connect.disconnect')}
            </button>
          )}
        </div>
      )}

      {status.pending && (
        <div className="space-y-2">
          <p className="text-sm">{t('amazonAds.connect.chooseProfile')}</p>
          {status.profileError && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{status.profileError}</p>}
          {!status.profiles.length && !status.profileError && (
            <p className="text-sm text-foreground-muted">{t('amazonAds.connect.noProfiles')}</p>
          )}
          <div className="flex flex-col gap-2">
            {status.profiles.map((p: any) => (
              <button
                key={p.profileId}
                type="button"
                className={`${btnGhost} justify-between`}
                disabled={!canWrite || busy}
                onClick={() => post({ profileId: p.profileId }, t('amazonAds.connect.connected'))}
              >
                <span className="min-w-0 truncate" title={p.name}>
                  {p.name}{' '}
                  <span className="text-xs text-foreground-muted">
                    ({p.countryCode}, {codeLabel(t, 'amazonAds.profileType', p.type)})
                  </span>
                </span>
                <span className="shrink-0 text-xs text-foreground-muted">{p.profileId}</span>
              </button>
            ))}
          </div>
          {canWrite && (
            <button type="button" className="text-xs underline" disabled={busy} onClick={disconnect}>
              {t('amazonAds.connect.startOver')}
            </button>
          )}
        </div>
      )}

      {canWrite && !status.pending && (
        <div className="space-y-4">
          <div className="space-y-1">
            <a
              className={`${btnPrimary} ${envReady ? '' : 'pointer-events-none opacity-50'}`}
              href={envReady ? CONNECT_URL : undefined}
              aria-disabled={!envReady}
            >
              {status.connected ? t('amazonAds.connect.signInDifferent') : t('amazonAds.connect.withAmazon')}
            </a>
            {!envReady && (
              <p className="text-xs text-foreground-muted">
                {t.rich('amazonAds.connect.notSetUp', { code: c => <code dir="ltr" className="break-all">{c}</code>, uri: status.oauth?.redirectUri ?? '' })}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium text-foreground-secondary">
              {needApp ? t('amazonAds.connect.byHandOwnApp') : t('amazonAds.connect.byHand')}
            </p>
            <div className="grid grid-cols-1 items-end gap-2 md:grid-cols-2">
              <label className="text-xs text-foreground-muted">
                <span className="block">{needApp ? t('amazonAds.connect.clientId') : t('amazonAds.connect.clientIdOptional')}</span>
                <input
                  className={inputCls}
                  // i18n-ignore
                  placeholder="amzn1.application-oa2-client..."
                  value={manual.clientId}
                  onChange={e => setManual(m => ({ ...m, clientId: e.target.value }))}
                />
              </label>
              <label className="text-xs text-foreground-muted">
                <span className="block">{needApp ? t('amazonAds.connect.clientSecret') : t('amazonAds.connect.clientSecretOptional')}</span>
                <input
                  className={inputCls}
                  type="password"
                  autoComplete="off"
                  value={manual.clientSecret}
                  onChange={e => setManual(m => ({ ...m, clientSecret: e.target.value }))}
                />
              </label>
              <label className="text-xs text-foreground-muted">
                <span className="block">{t('amazonAds.connect.refreshToken')}</span>
                <input
                  className={inputCls}
                  type="password"
                  autoComplete="off"
                  value={manual.refreshToken}
                  onChange={e => setManual(m => ({ ...m, refreshToken: e.target.value }))}
                />
              </label>
              <label className="text-xs text-foreground-muted">
                <span className="block">{t('amazonAds.connect.profileId')}</span>
                <input
                  className={inputCls}
                  value={manual.profileId}
                  onChange={e => setManual(m => ({ ...m, profileId: e.target.value.trim() }))}
                />
              </label>
            </div>
            <button
              type="button"
              className={btnPrimary}
              disabled={busy || !manual.refreshToken.trim() || !appOk}
              onClick={() =>
                post(
                  manualBody(),
                  manual.profileId ? t('amazonAds.connect.connected') : undefined
                )
              }
            >
              {manual.profileId ? t('amazonAds.connect.connect') : t('amazonAds.connect.loadProfiles')}
            </button>
          </div>
        </div>
      )}
      {!canWrite && !status.connected && (
        <p className="text-sm text-foreground-muted">{t('amazonAds.connect.readOnly')}</p>
      )}
      {msg && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{msg}</p>}
      <OwnAppPanel family="amazon_ads" onChange={() => onChanged()} />
    </div>
  )
}

const stateTone = (s: string) => (s === 'ENABLED' ? 'green' : s === 'PAUSED' ? 'amber' : 'muted')
const kpiCols = (t: T) => [
  { key: 'cost', label: t('amazonAds.cols.spend'), num: true, render: (r: any) => money(r.cost), sort: (r: any) => r.cost },
  { key: 'sales', label: t('amazonAds.cols.sales'), num: true, render: (r: any) => money(r.sales), sort: (r: any) => r.sales },
  { key: 'acos', label: t('amazonAds.cols.acos'), num: true, render: (r: any) => pct(r.acos), sort: (r: any) => r.acos ?? 999 },
  { key: 'clicks', label: t('amazonAds.cols.clicks'), num: true, render: (r: any) => count(r.clicks), sort: (r: any) => r.clicks },
  { key: 'cpc', label: t('amazonAds.cols.cpc'), num: true, render: (r: any) => money(r.cpc, 2), sort: (r: any) => r.cpc ?? 0 },
  { key: 'orders', label: t('amazonAds.cols.orders'), num: true, render: (r: any) => count(r.orders), sort: (r: any) => r.orders },
]

function Body({ tab, d, range, onChanged }: { tab: AadsTab; d: any; range: { from: string; to: string }; onChanged: () => void }) {
  const t = useTranslations('admin.marketing')
  // i18n-keys: admin.marketing.amazonAds.alertParams.*
  const alertParams = Object.fromEntries(ALERT_PARAMS.map(k => [k, t(`amazonAds.alertParams.${k}`)]))
  const canWrite = useCanWrite('amazon_ads')
  const [pending, setPending] = useState<Record<string, unknown> | null>(null)
  const ask = (p: Record<string, unknown>) => setPending(p)
  const prompt = (field: 'budget' | 'bid', current: number | null, make: (v: number) => Record<string, unknown>) => (
    <NumberEdit field={field} current={current} onSubmit={v => ask(make(v))} />
  )
  const dialog = pending && (
    <PreviewApply
      writeScope="amazon_ads:write"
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
          <WidgetArea area="amazon_ads.console.kpis" period={range}>
            <Kpi label={t('amazonAds.cols.spend')} value={money(k.cost)} delta={change(k.cost, p.cost)} invert />
            <Kpi label={t('amazonAds.overview.adSales')} value={money(k.sales)} delta={change(k.sales, p.sales)} />
            <Kpi label={t('amazonAds.cols.acos')} value={pct(k.acos)} sub={t('amazonAds.overview.acosSub')} highlight />
            <Kpi
              label={t('amazonAds.cols.tacos')}
              value={pct(d.tacos)}
              sub={d.tacos == null ? t('amazonAds.overview.tacosNeedsReport') : t('amazonAds.overview.tacosOf', { total: money(d.totalSales) })}
            />
            <Kpi label={t('amazonAds.cols.roas')} value={k.roas == null ? '-' : `${k.roas.toFixed(2)}x`} />
            <Kpi label={t('amazonAds.cols.orders')} value={count(k.orders)} sub={t('amazonAds.overview.ordersSub', { clicks: count(k.clicks), cpc: money(k.cpc, 2) })} />
          </WidgetArea>
          <WidgetArea area="amazon_ads.console.trend" period={range} kind="blocks" cols={1}>
          <Section title={t('amazonAds.overview.byDay')}>
            {d.daily.length ? (
              <TrendChart
                points={d.daily.map((x: any) => ({ label: x.date, cost: x.cost, sales: x.sales, clicks: x.clicks }))}
                series={series(t)}
                ariaLabel={t('amazonAds.overview.chartLabel')}
              />
            ) : (
              <Empty msg={t('amazonAds.overview.noReport')} />
            )}
          </Section>
          </WidgetArea>
        </div>
      )
    }
    case 'campaigns':
      return (
        <Section title={t('amazonAds.tabs.campaigns')} action={<ExportButton exportKey="amazon-ads.campaigns" range={range} />}>
          <Table
            rows={d.rows}
            rowKey={(r: any) => r.campaignId}
            empty={t('amazonAds.campaigns.empty')}
            cols={[
              { key: 'name', wrap: true, label: t('amazonAds.cols.campaign'), render: (r: any) => r.name },
              { key: 'state', label: t('amazonAds.cols.state'), render: (r: any) => <Badge tone={stateTone(r.state)}>{codeLabel(t, 'amazonAds.state', r.state)}</Badge> },
              { key: 'type', label: t('amazonAds.cols.targeting'), render: (r: any) => r.targeting ?? '-' },
              {
                key: 'budget',
                label: t('amazonAds.cols.dailyBudget'),
                num: true,
                render: (r: any) =>
                  canWrite
                    ? prompt('budget', r.budget, v => ({
                        action: 'campaign.budget',
                        campaignId: r.campaignId,
                        budget: v,
                      }))
                    : money(r.budget),
              },
              ...kpiCols(t),
              ...(canWrite
                ? [
                    {
                      key: 'act',
                      label: '',
                      render: (r: any) => (
                        <span className="flex justify-end">
                          <IconButton
                            icon={r.state === 'ENABLED' ? Pause : Play}
                            label={r.state === 'ENABLED' ? t('amazonAds.actions.pause') : t('amazonAds.actions.enable')}
                            size="sm"
                            onClick={() =>
                              ask({
                                action: 'campaign.state',
                                campaignId: r.campaignId,
                                state: r.state === 'ENABLED' ? 'PAUSED' : 'ENABLED',
                              })
                            }
                          />
                        </span>
                      ),
                    },
                  ]
                : []),
            ]}
          />
          {dialog}
        </Section>
      )
    case 'keywords':
      return (
        <Section title={t('amazonAds.tabs.keywords')} action={<ExportButton exportKey="amazon-ads.keywords" range={range} />}>
          <Table
            rows={d.rows}
            rowKey={(r: any) => r.keywordId}
            empty={t('amazonAds.keywords.empty')}
            cols={[
              {
                key: 'text',
                wrap: true,
                label: t('amazonAds.cols.keyword'),
                render: (r: any) => (
                  <span>
                    {r.text} {r.negative && <Badge tone="red">{t('amazonAds.keywords.negative')}</Badge>}
                  </span>
                ),
              },
              { key: 'match', label: t('amazonAds.cols.match'), render: (r: any) => r.matchType.toLowerCase().replace('negative_', '') },
              {
                key: 'where',
                wrap: true,
                label: t('amazonAds.cols.campaignAdGroup'),
                render: (r: any) => (
                  <span className="text-xs">
                    {r.campaign} / {r.adGroup}
                  </span>
                ),
              },
              { key: 'state', label: t('amazonAds.cols.state'), render: (r: any) => <Badge tone={stateTone(r.state)}>{codeLabel(t, 'amazonAds.state', r.state)}</Badge> },
              {
                key: 'bid',
                label: t('amazonAds.cols.bid'),
                num: true,
                render: (r: any) =>
                  r.negative
                    ? '-'
                    : canWrite
                      ? prompt('bid', r.bid, v => ({ action: 'keyword.bid', keywordId: r.keywordId, bid: v }))
                      : money(r.bid, 2),
              },
              ...kpiCols(t),
              ...(canWrite
                ? [
                    {
                      key: 'act',
                      label: '',
                      render: (r: any) =>
                        r.negative ? null : (
                          <span className="flex justify-end">
                            <IconButton
                              icon={r.state === 'ENABLED' ? Pause : Play}
                              label={r.state === 'ENABLED' ? t('amazonAds.actions.pause') : t('amazonAds.actions.enable')}
                              size="sm"
                              onClick={() =>
                                ask({
                                  action: 'keyword.state',
                                  keywordId: r.keywordId,
                                  state: r.state === 'ENABLED' ? 'PAUSED' : 'ENABLED',
                                })
                              }
                            />
                          </span>
                        ),
                    },
                  ]
                : []),
            ]}
          />
          {dialog}
        </Section>
      )
    case 'searchterms':
      return (
        <Section title={t('amazonAds.tabs.searchterms')} action={<ExportButton exportKey="amazon-ads.search-terms" range={range} />}>
          <p className="text-xs text-foreground-muted mb-3">
            {t('amazonAds.searchTerms.note', { harvest: String(d.harvest), waste: String(d.waste) })}
          </p>
          <Table
            rows={d.rows}
            rowKey={(r: any) => `${r.adGroupId}:${r.term}`}
            empty={t('amazonAds.searchTerms.empty')}
            cols={[
              { key: 'term', wrap: true, label: t('amazonAds.cols.searchTerm'), render: (r: any) => r.term },
              {
                key: 'where',
                wrap: true,
                label: t('amazonAds.cols.campaignAdGroup'),
                render: (r: any) => (
                  <span className="text-xs">
                    {r.campaign} / {r.adGroup}
                  </span>
                ),
              },
              ...kpiCols(t),
              {
                key: 'do',
                label: '',
                render: (r: any) =>
                  !canWrite || !r.suggestion ? (
                    r.isNegative ? (
                      <Badge>{t('amazonAds.keywords.negative')}</Badge>
                    ) : r.isExact ? (
                      <Badge tone="green">{t('amazonAds.searchTerms.exact')}</Badge>
                    ) : null
                  ) : r.suggestion === 'harvest' ? (
                    <button
                      type="button"
                      className="text-xs text-accent-500 underline"
                      onClick={() =>
                        ask({
                          action: 'keyword.add',
                          campaignId: r.campaignId,
                          adGroupId: r.adGroupId,
                          text: r.term,
                          matchType: 'EXACT',
                          bid: Math.max(1, Math.round((r.cpc ?? 5) * 100) / 100),
                        })
                      }
                    >
                      {t('amazonAds.searchTerms.addExact')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="text-xs text-red-500 underline"
                      onClick={() =>
                        ask({
                          action: 'negative.add',
                          campaignId: r.campaignId,
                          adGroupId: r.adGroupId,
                          text: r.term,
                          matchType: 'NEGATIVE_EXACT',
                        })
                      }
                    >
                      {t('amazonAds.searchTerms.addNegative')}
                    </button>
                  ),
              },
            ]}
          />
          {dialog}
        </Section>
      )
    case 'products':
      return (
        <Section title={t('amazonAds.products.title')} action={<ExportButton exportKey="amazon-ads.products" range={range} />}>
          <Table
            rows={d.rows}
            rowKey={(r: any) => r.sku}
            empty={t('amazonAds.products.empty')}
            cols={[
              { key: 'name', wrap: true, label: t('amazonAds.cols.product'), render: (r: any) => r.name ?? r.sku },
              {
                key: 'stock',
                label: t('amazonAds.cols.stock'),
                render: (r: any) =>
                  r.stockStatus ? (
                    <Badge tone={/out/i.test(r.stockStatus) ? 'red' : 'green'}>{r.stockStatus}</Badge>
                  ) : (
                    '-'
                  ),
              },
              ...kpiCols(t),
              {
                key: 'units',
                label: t('amazonAds.cols.units'),
                num: true,
                render: (r: any) => count(r.units),
                sort: (r: any) => r.units,
              },
              {
                key: 'profit',
                label: t('amazonAds.cols.profitAfterAds'),
                num: true,
                render: (r: any) =>
                  r.profitAfterAds == null ? (
                    <span className="text-xs text-foreground-muted">{t('amazonAds.products.noCost')}</span>
                  ) : (
                    <span className={r.profitAfterAds < 0 ? 'text-red-500' : ''}>{money(r.profitAfterAds)}</span>
                  ),
                sort: (r: any) => r.profitAfterAds ?? -1e12,
              },
            ]}
          />
        </Section>
      )
    case 'alerts':
      return <ChannelAlerts channel="amazon_ads" params={alertParams} />
    case 'changes':
      return <ChangeHistory channel="amazon_ads" />
    case 'runs':
      return <JobRuns channel="amazon_ads" />
  }
}

function NumberEdit({
  field,
  current,
  onSubmit,
}: {
  field: 'budget' | 'bid'
  current: number | null
  onSubmit: (v: number) => void
}) {
  const t = useTranslations('admin.marketing')
  const [editing, setEditing] = useState(false)
  const [v, setV] = useState(String(current ?? ''))
  if (!editing)
    return (
      <button
        type="button"
        className="underline decoration-dotted"
        title={field === 'budget' ? t('amazonAds.edit.changeBudget') : t('amazonAds.edit.changeBid')}
        onClick={() => setEditing(true)}
      >
        {money(current, 2)}
      </button>
    )
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <input
        className={`${inputCls} !w-24`}
        type="number"
        min={0}
        value={v}
        aria-label={field === 'budget' ? t('amazonAds.edit.budget') : t('amazonAds.edit.bid')}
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
        {t('amazonAds.edit.preview')}
      </button>
    </span>
  )
}
