'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Plus, RefreshCw, Unplug } from 'lucide-react'
import { Badge, RangePresets, TabActionsHost, TabActionsPortal, Tabs, api, lastDays } from '@/components/admin/kit/core'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { ListSkeleton } from '@/components/admin/kit/states'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import { useConfirm } from '@/contexts/ConfirmContext'
import DatePicker from '@/components/ui/DatePicker'
import type { EcomMetaAdsStatus } from '@controller/lib/marketing/meta-ads/account'
import ConnectionPanel, { API } from './_components/ConnectionPanel'
import CampaignBuilder, { type BuilderBootstrap } from './_components/CampaignBuilder'
import { AdsView, CampaignsView, ChangesView, OverviewView } from './_components/ReportViews'

type Tab = 'overview' | 'campaigns' | 'ads' | 'changes'
const TABS: Tab[] = ['overview', 'campaigns', 'ads', 'changes']
const OAUTH_ERRORS = ['not_configured', 'invalid_app_id', 'bad_state', 'access_denied', 'missing_params']

/** The sign-in result the Meta callback put in the query string (?connected=1&pick=1 or ?connected=0&error=), then cleared. */
function readReturn(): { connected: boolean; error: string | null } | null {
  if (typeof window === 'undefined') return null
  const p = new URLSearchParams(window.location.search)
  const connected = p.get('connected')
  if (connected == null) return null
  const error = p.get('error')
  window.history.replaceState(null, '', window.location.pathname)
  return { connected: connected === '1', error }
}

// Marketing > Meta Ads: ecom's own ad account. Reports are read live from Meta; every write is validated, and only applied
// in live mode; campaigns are created paused and Launch is the only step that spends.
export default function EcomMetaAdsClient({ initialStatus, canWrite }: { initialStatus: EcomMetaAdsStatus; canWrite: boolean }) {
  const t = useTranslations('controller.marketing')
  const toast = useActionToast()
  const confirm = useConfirm()
  const [status, setStatus] = useState(initialStatus)
  const [oauthError, setOauthError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('overview')
  const [range, setRange] = useState(() => lastDays(30))
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  // Only the latest report lands: a fast tab or range change never shows an older answer.
  const seq = useRef(0)
  const [bootstrap, setBootstrap] = useState<BuilderBootstrap | null>(null)
  const [building, setBuilding] = useState(false)
  const connected = status.connected
  const currency = status.currency ?? 'INR'

  useEffect(() => {
    const back = readReturn()
    if (!back) return
    if (!back.connected) {
      setOauthError(back.error && OAUTH_ERRORS.includes(back.error) ? t(`metaAds.connect.errors.${back.error}`) : t('metaAds.connect.errors.generic', { error: back.error ?? '' }))
      return
    }
    api<EcomMetaAdsStatus>(`${API}/connection`).then(r => r.ok && setStatus(r.data))
  }, [t])

  const load = useCallback(
    (fresh = false) => {
      if (!connected) return
      const id = ++seq.current
      setLoading(true)
      setLoadError(null)
      const q = new URLSearchParams({ tab, from: range.from, to: range.to, ...(fresh ? { fresh: '1' } : {}) })
      api<{ data: unknown }>(`${API}/report?${q}`).then(r => {
        if (id !== seq.current) return
        setLoading(false)
        if (r.ok) setData({ tab, value: r.data.data })
        else setLoadError(r.data.error ?? null)
      })
    },
    [connected, tab, range]
  )
  useEffect(() => load(), [load, reload])

  const openBuilder = async () => {
    if (!bootstrap) {
      const r = await api<BuilderBootstrap>(`${API}/campaigns`)
      if (!r.ok) return toast.error(r.data.error ?? '')
      setBootstrap(r.data)
    }
    setTab('campaigns')
    setBuilding(true)
  }

  const disconnect = async () => {
    const ok = await confirm({ title: t('metaAds.account.disconnect'), message: t('metaAds.account.disconnectConfirm'), confirmLabel: t('metaAds.account.disconnect'), variant: 'danger' })
    if (!ok) return
    const r = await api<EcomMetaAdsStatus>(`${API}/connection`, { method: 'DELETE' })
    if (r.ok) setStatus(r.data)
    else toast.error(r.data.error ?? '')
  }

  const current = data?.tab === tab ? data.value : null
  const changed = (message: string) => {
    toast.success(message)
    setReload(n => n + 1)
  }

  return (
    <div className="space-y-4">
      {connected && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-foreground-secondary">
          <span className="font-medium text-foreground">{status.adAccountName || status.adAccountId}</span>
          <span>{status.adAccountId}</span>
          <Badge tone={status.writeMode === 'live' ? 'green' : 'amber'}>{status.writeMode === 'live' ? t('metaAds.account.live') : t('metaAds.account.validate')}</Badge>
          {canWrite && <IconButton icon={Unplug} label={t('metaAds.account.disconnect')} onClick={disconnect} />}
        </div>
      )}

      {connected && <p className="text-xs text-foreground-muted">{status.writeMode === 'live' ? t('metaAds.account.liveHint') : t('metaAds.account.validateHint')}</p>}
      {connected && !status.page && <p className="text-xs text-amber-600">{t('metaAds.account.noPage')}</p>}

      {!connected && <ConnectionPanel status={status} canWrite={canWrite} onStatus={setStatus} error={oauthError} />}

      {connected && (
        <TabActionsHost>
          <Tabs
            tabs={TABS.map(id => ({ id, label: t(`metaAds.tabs.${id}`) }))}
            value={tab}
            onChange={setTab}
            actions={
              <>
                {canWrite && <IconButton icon={Plus} label={t('metaAds.builder.new')} onClick={openBuilder} />}
                <IconButton icon={RefreshCw} label={t('metaAds.range.refresh')} busy={loading} onClick={() => load(true)} />
              </>
            }
          />
          {tab !== 'changes' && (
            <TabActionsPortal>
              <div className="flex flex-wrap items-center gap-2 text-xs text-foreground-muted">
                <RangePresets value={range} onChange={setRange} />
                <DatePicker value={range.from} max={range.to} onChange={v => v && setRange(r => ({ ...r, from: v }))} />
                {t('metaAds.range.to')}
                <DatePicker value={range.to} min={range.from} onChange={v => v && setRange(r => ({ ...r, to: v }))} />
              </div>
            </TabActionsPortal>
          )}

          <div className="mt-4 space-y-4">
            {building && bootstrap && (
              <CampaignBuilder
                bootstrap={bootstrap}
                writeMode={status.writeMode}
                onClose={() => setBuilding(false)}
                onCreated={message => {
                  setBuilding(false)
                  changed(message)
                }}
              />
            )}
            {loadError && (
              <p role="alert" className="text-sm text-red-600">
                {loadError}
              </p>
            )}
            <ListBusy nav={false} busy={loading} dim={!!current}>
              {!current ? (
                loading && <ListSkeleton kpis={tab === 'overview' ? 4 : 0} />
              ) : tab === 'overview' ? (
                <OverviewView data={current} currency={currency} />
              ) : tab === 'campaigns' ? (
                <CampaignsView rows={current} currency={currency} canWrite={canWrite} onChanged={changed} />
              ) : tab === 'ads' ? (
                <AdsView rows={current} currency={currency} />
              ) : (
                <ChangesView rows={current} />
              )}
            </ListBusy>
          </div>
        </TabActionsHost>
      )}
    </div>
  )
}
