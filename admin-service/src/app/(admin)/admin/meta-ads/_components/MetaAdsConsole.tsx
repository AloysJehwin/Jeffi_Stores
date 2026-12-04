'use client'

import { ExportButton } from '@/components/admin/export/ExportButton'
import { useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Image as ImageIcon, Pause, Play, Plus, RefreshCw, Send, Unplug, Wallet } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import ConnectionsGear, { NotConnectedState, type ConnectionState } from '@/components/admin/ConnectionsGear'
import MetaAppCard from '@/components/admin/MetaAppCard'
import { ap } from '@/lib/shared/admin-path'
import { oauthFailureText, oauthNetworkName } from '@/lib/integrations/oauth-networks'
import { useCanWrite } from '@/contexts/AdminScopesContext'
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
  KpiGrid,
  RangePresets,
  Section,
  TabAction,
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
  when,
} from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import type { MadsTab } from '@/lib/meta-ads/console'
import BrandApprovalsPanel from '@/components/admin/channels/BrandApprovalsPanel'
import { ChangeImageDialog, NewAdDialog } from './AdCreativeDialogs'
import { MetaAdsBodyLoading, MetaAdsTabLoading } from './skeletons'

// 'brands' is rendered here, not loaded from the console API.
type Tab = MadsTab | 'brands'

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'campaigns', label: 'Campaigns' },
  { id: 'adsets', label: 'Ad sets' },
  { id: 'ads', label: 'Ads' },
  { id: 'breakdowns', label: 'Audience & placement' },
  { id: 'capi', label: 'Conversions API' },
  { id: 'brands', label: 'Catalogue brands' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'changes', label: 'Change history' },
  { id: 'runs', label: 'Job runs' },
]
const DATA_TABS = new Set<Tab>(['overview', 'campaigns', 'adsets', 'ads', 'breakdowns', 'capi'])
const ACTIONS = '/api/admin/meta-ads/console/actions'
const ALERT_PARAMS = { minRoas: 'min ROAS', minSpend: 'minimum spend', days: 'days' }
const SERIES: SeriesDef[] = [
  { key: 'spend', label: 'Spend', color: 'rgb(239 68 68)', kind: 'line', axis: 'money', on: true },
  { key: 'value', label: 'Purchase value', color: 'rgb(16 185 129)', kind: 'line', axis: 'money', on: true },
  { key: 'linkClicks', label: 'Link clicks', color: 'rgb(59 130 246)', kind: 'bar', axis: 'count', on: true },
]
const ERRORS: Record<string, string> = {
  not_configured: 'Facebook sign-in is not set up. Add your own Meta app in the gear, or the platform sets META_APP_ID / META_APP_SECRET.',
  bad_state: 'The sign-in link expired. Try again.',
  invalid_app_id: 'The platform Meta app ID (META_APP_ID) is not a valid app ID, so Facebook rejects it. Set it to the numeric App ID from developers.facebook.com, or add your own Meta app in the gear.',
}

export default function MetaAdsConsole() {
  const router = useRouter()
  const sp = useSearchParams()
  const tabParam = sp.get('tab') as Tab | null
  const [tab, setTabState] = useState<Tab>(tabParam && TABS.some(t => t.id === tabParam) ? tabParam : 'overview')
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
    else setError(r.data.error || 'Could not load')
  }, [])
  useEffect(() => {
    loadStatus()
  }, [loadStatus])

  useEffect(() => {
    if (sp.get('connect') === '1') setGearOpen(true)
  }, [sp])

  useEffect(() => {
    const c = sp.get('connected')
    if (!c) return
    if (c === '0') setBanner({ ok: false, text: oauthFailureText(oauthNetworkName(sp.get('provider'), 'Meta Ads'), sp.get('error'), ERRORS) })
    else setBanner({ ok: true, text: 'Signed in with Facebook. Choose the ad account in the gear (top right).' })
    if (c === '0' || sp.get('pick')) setGearOpen(true)
    const url = new URL(window.location.href)
    ;['connected', 'provider', 'error', 'pick'].forEach(k => url.searchParams.delete(k))
    window.history.replaceState(null, '', url.toString())
  }, [sp])

  useEffect(() => {
    if (!status?.connected || !DATA_TABS.has(tab)) return
    setError(null)
    api(`/api/admin/meta-ads/console?${new URLSearchParams({ tab, ...range })}`).then(r =>
      r.ok ? setLoaded({ tab, data: r.data.data }) : setError(r.data.error || 'Failed to load')
    )
  }, [tab, range, status?.connected, reloadKey])

  function setTab(next: Tab) {
    setTabState(next)
    const params = new URLSearchParams(sp.toString())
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
        ? { ok: false, text: r.data.error || 'Failed' }
        : {
            ok: r.data.status !== 'error',
            text:
              r.data.status === 'success'
                ? kind === 'capi'
                  ? `Sent ${r.data.counts?.sent ?? 0} purchases to Meta.`
                  : 'Synced the last 30 days from Meta.'
                : `Finished with problems: ${(r.data.errors ?? []).map((e: any) => `${e.step}: ${e.message}`).join('; ')}`,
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
    <div className="space-y-5">
      <PageHeader
        title="Meta Ads"
        description="Facebook and Instagram ads: spend, purchases, true ROAS from your orders, and the Conversions API"
        actions={
          <ConnectionsGear title="Meta Ads connection" scope="meta_ads" state={state} open={gearOpen} onOpenChange={setGearOpen}>
            {status ? (
              <ConnectPanel status={status} canWrite={canWrite} onChanged={onConnChanged} />
            ) : error ? (
              <p className="text-sm text-foreground-muted">{error}</p>
            ) : (
              <LoadingLines lines={3} />
            )}
          </ConnectionsGear>
        }
      />

      {!status ? (
        error ? <ErrorState body={error} /> : <MetaAdsBodyLoading tab={tab} />
      ) : !status.connected ? (
        <NotConnectedState provider="Meta Ads" onOpen={() => setGearOpen(true)} />
      ) : (
        <>
          <div className="space-y-1">
            <div className="flex items-center gap-3 flex-wrap">
              <RangePresets value={range} onChange={setRange} />
              <span className="flex-1 basis-40 min-w-0 truncate text-xs text-foreground-muted" title={`${status.adAccountName} (${status.adAccountId})`}>
                {status.adAccountName} ({status.adAccountId}) ·{' '}
                {status.connectedVia === 'manual' ? 'system user token' : 'Facebook sign-in'}
              </span>
            </div>
            {status.tokenExpiresAt && (
              <p className="text-xs text-foreground-muted">sign-in valid until {when(status.tokenExpiresAt)}</p>
            )}
          </div>
          <Tabs
            tabs={TABS}
            value={tab}
            onChange={setTab}
            actions={
              <>
                {canManage && tab === 'ads' && <TabAction icon={<Plus className="w-4 h-4" />} label="New ad" onClick={() => setNewAd(true)} />}
                {canWrite && (
                  <>
                    <IconButton icon={RefreshCw} label="Sync now" busy={busy === 'sync'} onClick={() => run('sync')} />
                    <IconButton icon={Send} label="Send purchases to Meta now" busy={busy === 'capi'} onClick={() => run('capi')} />
                  </>
                )}
              </>
            }
          />
          {newAd && canManage && (
            <NewAdDialog
              onClose={() => setNewAd(false)}
              onDone={() => {
                setBanner({ ok: true, text: 'Ad created (paused). Activate it from the Ads tab when ready.' })
                reload()
              }}
            />
          )}
          {tab === 'brands' ? (
            <BrandApprovalsPanel channel="meta_ads" />
          ) : error ? (
            <ErrorState body={error} />
          ) : DATA_TABS.has(tab) && !data ? (
            <MetaAdsTabLoading tab={tab} />
          ) : (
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
          )}
        </>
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
    else setMsg(r.data.error || 'Could not connect')
  }
  const disconnect = async () => {
    setBusy(true)
    await api('/api/admin/meta-ads/connection', { method: 'DELETE' })
    setBusy(false)
    onChanged('Meta Ads disconnected. Synced data is kept.')
  }

  return (
    <div className="space-y-5">
      {status.connected && (
        <div className="rounded-xl border border-border-default p-4 space-y-1">
          <p className="text-sm font-medium text-foreground">
            {status.adAccountName} <span className="text-foreground-muted">({status.adAccountId})</span>
          </p>
          <p className="text-xs text-foreground-muted">
            {status.connectedVia === 'manual' ? 'System user token, entered by hand' : 'Facebook sign-in'}
            {status.tokenExpiresAt ? ` · valid until ${when(status.tokenExpiresAt)}` : ''}
            {` · pixel ${status.pixelId ?? 'not set'}`}
          </p>
          {canWrite && (
            <button type="button" className={`${btnGhost} mt-2 text-red-600`} disabled={busy} onClick={disconnect}>
              <Unplug className="w-4 h-4" /> Disconnect
            </button>
          )}
        </div>
      )}

      {status.pending && (
        <div className="space-y-2">
          <p className="text-sm">Choose the ad account for this store:</p>
          {status.accountError && <p className="text-sm text-red-500">{status.accountError}</p>}
          {!status.accounts.length && !status.accountError && (
            <p className="text-sm text-foreground-muted">This Facebook user has no ad accounts.</p>
          )}
          {status.accounts.map((a: any) => (
            <button
              key={a.id}
              type="button"
              className={`${btnGhost} w-full justify-between`}
              disabled={!canWrite || busy}
              onClick={() => post({ adAccountId: a.id }, 'Meta Ads connected. Use Sync now to pull the last 30 days.')}
            >
              <span className="min-w-0 truncate" title={a.name}>{a.name}</span>
              <span className="shrink-0 text-xs text-foreground-muted">
                {a.id} · {a.currency}
              </span>
            </button>
          ))}
          {canWrite && (
            <button type="button" className="text-xs underline" disabled={busy} onClick={disconnect}>
              Start over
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
              {status.connected ? 'Sign in with a different Facebook user' : 'Connect with Facebook'}
            </a>
            {!oauthOk && (
              <p className="text-xs text-foreground-muted">
                Sign-in is not set up on this platform. Use your own Meta app (below), with redirect URI{' '}
                <code className="break-all">{status.oauth?.redirectUri}</code>. A system user token works without it.
              </p>
            )}
          </div>
          <div className="space-y-2">
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3 items-end">
              <label className="text-xs text-foreground-muted md:col-span-2">
                Or a system user access token (Business Settings, does not expire)
                <input
                  className={inputCls}
                  type="password"
                  autoComplete="off"
                  value={manual.accessToken}
                  onChange={e => setManual(m => ({ ...m, accessToken: e.target.value }))}
                />
              </label>
              <label className="text-xs text-foreground-muted">
                Ad account id
                <input
                  className={inputCls}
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
              onClick={() => post(manual, 'Meta Ads connected. Use Sync now to pull the last 30 days.')}
            >
              Connect
            </button>
          </div>
        </div>
      )}
      {!canWrite && !status.connected && (
        <p className="text-sm text-foreground-muted">
          Meta Ads is not connected yet. An admin with Meta Ads write access can connect it.
        </p>
      )}
      {msg && <p className="text-sm text-red-500">{msg}</p>}
      {canWrite && <MetaAppCard own={!!status.oauth?.ownApp} canWrite={canWrite} onChanged={() => onChanged()} />}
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
const kpiCols = [
  { key: 'spend', label: 'Spend', num: true, render: (r: any) => money(r.spend), sort: (r: any) => r.spend },
  {
    key: 'purchases',
    label: 'Purchases',
    num: true,
    render: (r: any) => count(r.purchases),
    sort: (r: any) => r.purchases,
  },
  { key: 'value', label: 'Value', num: true, render: (r: any) => money(r.value), sort: (r: any) => r.value },
  {
    key: 'roas',
    label: 'ROAS',
    num: true,
    render: (r: any) => (r.roas == null ? '-' : `${r.roas.toFixed(2)}x`),
    sort: (r: any) => r.roas ?? 0,
  },
  {
    key: 'cpa',
    label: 'Cost / purchase',
    num: true,
    render: (r: any) => money(r.cpa),
    sort: (r: any) => r.cpa ?? 1e12,
  },
  {
    key: 'clicks',
    label: 'Link clicks',
    num: true,
    render: (r: any) => count(r.linkClicks),
    sort: (r: any) => r.linkClicks,
  },
  { key: 'ctr', label: 'CTR', num: true, render: (r: any) => pct(r.ctr, 2), sort: (r: any) => r.ctr ?? 0 },
]

function Body({ tab, d, status, range, onChanged }: { tab: MadsTab; d: any; status: any; range: { from: string; to: string }; onChanged: () => void }) {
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
        <div className="space-y-5">
          <KpiGrid>
            <Kpi label="Spend" value={money(k.spend)} delta={change(k.spend, p.spend)} invert />
            <Kpi
              label="Purchases (Meta)"
              value={count(k.purchases)}
              delta={change(k.purchases, p.purchases)}
              sub={money(k.value)}
            />
            <Kpi label="ROAS (Meta)" value={k.roas == null ? '-' : `${k.roas.toFixed(2)}x`} />
            <Kpi
              label="True ROAS"
              value={d.trueRoas == null ? '-' : `${d.trueRoas.toFixed(2)}x`}
              sub={`${count(d.ours.orders)} orders, ${money(d.ours.revenue)} in your store from Meta`}
              highlight
            />
            <Kpi label="Reach" value={count(k.reach)} sub={`${count(k.impressions)} impressions`} />
            <Kpi label="Cost / purchase" value={money(k.cpa)} sub={`CPC ${money(k.cpc, 2)}`} />
          </KpiGrid>
          <Section title="By day">
            {d.daily.length ? (
              <TrendChart
                points={d.daily.map((x: any) => ({
                  label: x.date,
                  spend: x.spend,
                  value: x.value,
                  linkClicks: x.linkClicks,
                }))}
                series={SERIES}
                ariaLabel="Meta spend and purchase value by day"
              />
            ) : (
              <Empty msg="No data yet. Sync now (top right)." />
            )}
          </Section>
          <p className="text-xs text-foreground-muted">
            True ROAS counts your own orders that came from Meta (a Meta click id or a facebook/instagram UTM source),
            so it does not depend on Meta&apos;s attribution.
          </p>
        </div>
      )
    }
    case 'campaigns':
    case 'adsets':
    case 'ads': {
      const level = tab === 'campaigns' ? 'campaign' : tab === 'adsets' ? 'adset' : 'ad'
      return (
        <Section title={TABS.find(t => t.id === tab)!.label} action={<ExportButton exportKey={`meta-ads.${tab}`} range={range} />}>
          <Table
            rows={d.rows}
            rowKey={(r: any) => r.id}
            empty="Nothing synced yet."
            cols={[
              {
                key: 'name',
                label: 'Name',
                render: (r: any) => (
                  <span className="flex items-center gap-2">
                    {r.thumbnail && <img src={r.thumbnail} alt="" className="w-8 h-8 shrink-0 rounded object-cover" />}
                    {r.name}
                  </span>
                ),
              },
              {
                key: 'status',
                label: 'Status',
                render: (r: any) => <Badge tone={statusTone(r.effective ?? r.status)}>{r.effective ?? r.status}</Badge>,
              },
              ...(level !== 'ad'
                ? [{ key: 'budget', label: 'Daily budget', num: true, render: (r: any) => money(r.dailyBudget) }]
                : []),
              ...kpiCols,
              ...(canManage
                ? [
                    {
                      key: 'act',
                      label: '',
                      render: (r: any) => (
                        <span className="flex items-center justify-end gap-1 text-xs">
                          <IconButton
                            icon={r.status === 'ACTIVE' ? Pause : Play}
                            label={r.status === 'ACTIVE' ? 'Pause' : 'Activate'}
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
                            <IconButton icon={ImageIcon} label="Change image" size="sm" onClick={() => setImageAd({ id: r.id, name: r.name, thumbnail: r.thumbnail })} />
                          )}
                          {level !== 'ad' && r.dailyBudget != null && (
                            <BudgetEdit
                              current={Number(r.dailyBudget)}
                              onSubmit={(v: number) => setPending({ action: 'budget', level, id: r.id, dailyBudget: v })}
                            />
                          )}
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
      const titles: Record<string, string> = { age_gender: 'Age and gender', placement: 'Placement', region: 'Region' }
      return (
        <div className="space-y-5">
          {Object.keys(titles).map(dim => (
            <Section key={dim} title={`${titles[dim]} (last 30 days)`}>
              <Table
                rows={d.breakdowns[dim] ?? []}
                rowKey={(r: any) => r.key}
                empty="No data yet."
                cols={[{ key: 'key', label: titles[dim], render: (r: any) => r.key }, ...kpiCols]}
              />
            </Section>
          ))}
        </div>
      )
    }
    case 'capi':
      return <CapiView d={d} status={status} onChanged={onChanged} />
    case 'alerts':
      return <ChannelAlerts channel="meta_ads" params={ALERT_PARAMS} />
    case 'changes':
      return <ChangeHistory channel="meta_ads" />
    case 'runs':
      return <JobRuns channel="meta_ads" labels={{ sync: 'Account sync', capi: 'Conversions API' }} />
  }
}

function CapiView({ d, status, onChanged }: { d: any; status: any; onChanged: () => void }) {
  const canWrite = useCanWrite('meta_ads')
  const [pixel, setPixel] = useState(status.pixelId ?? '')
  const [token, setToken] = useState('')
  const toast = useActionToast()
  const c = d.counts ?? {}
  const keys = d.matchedKeys ?? {}
  const sent = Number(c.sent ?? 0)
  return (
    <div className="space-y-5">
      <KpiGrid>
        <Kpi label="Sent, 30 days" value={count(sent)} highlight />
        <Kpi label="Failed" value={count(Number(c.failed ?? 0))} />
        <Kpi
          label="Not sent"
          value={count(Number(c.skipped ?? 0))}
          sub="buyer refused ad cookies, or nothing to match on"
        />
        <Kpi
          label="With email or phone"
          value={pct(sent ? Math.max(keys.em ?? 0, keys.ph ?? 0) / sent : null, 0)}
          sub="better matching in Meta"
        />
        <Kpi label="With a Meta click id" value={pct(sent ? (keys.fbc ?? 0) / sent : null, 0)} />
        <Kpi label="Last sent" value={c.last_sent ? when(c.last_sent) : '-'} />
      </KpiGrid>
      <Section title="Setup">
        <p className="text-xs text-foreground-muted mb-3">
          Each paid order (cash on delivery once delivered) is sent to Meta as a Purchase within 15 minutes, with the
          order id as the event id. Email and phone are hashed and only sent when the buyer accepted advertising
          cookies.
        </p>
        {canWrite ? (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3 items-end">
            <label className="text-xs text-foreground-muted">
              Pixel (dataset) id
              <input className={inputCls} value={pixel} onChange={e => setPixel(e.target.value.trim())} />
            </label>
            <label className="text-xs text-foreground-muted">
              Conversions API token {status.capiToken ? '(set; leave blank to keep)' : '(optional)'}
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
                toast.result({ ok: r.ok, text: r.ok ? 'Saved.' : r.data.error || 'Could not save' })
                if (r.ok) onChanged()
              }}
            >
              Save
            </button>
          </div>
        ) : (
          <p className="text-sm">Pixel: {status.pixelId ?? 'not set'}</p>
        )}
      </Section>
      <Section title="Recent events">
        <Table
          rows={d.recent ?? []}
          rowKey={(r: any) => `${r.order_id}:${r.event_name}`}
          empty="Nothing sent yet."
          cols={[
            { key: 'when', label: 'When', render: (r: any) => when(r.sent_at ?? r.created_at) },
            { key: 'order', label: 'Order', render: (r: any) => r.order_number ?? r.order_id },
            { key: 'value', label: 'Value', num: true, render: (r: any) => money(Number(r.value), 2) },
            { key: 'keys', label: 'Matched on', render: (r: any) => (r.matched_keys ?? []).join(', ') || '-' },
            {
              key: 'status',
              label: 'Status',
              render: (r: any) => (
                <span title={r.error ?? undefined}>
                  <Badge tone={r.status === 'sent' ? 'green' : r.status === 'failed' ? 'red' : 'muted'}>
                    {r.status}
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
  const [editing, setEditing] = useState(false)
  const [v, setV] = useState(String(current))
  if (!editing) {
    return <IconButton icon={Wallet} label="Change daily budget" size="sm" onClick={() => { setV(String(current)); setEditing(true) }} />
  }
  return (
    <span className="inline-flex gap-1 items-center">
      <input
        className={`${inputCls} !w-24`}
        type="number"
        min={0}
        value={v}
        aria-label="New daily budget"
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
        Preview
      </button>
      <button type="button" className="text-xs text-foreground-muted" onClick={() => setEditing(false)}>
        Cancel
      </button>
    </span>
  )
}
