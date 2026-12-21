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
import { formatCid } from '@/lib/google-ads/format'
import type { EcomAdsStatus } from '@controller/lib/marketing/google-ads/account'
import type { EcomAdsPreset } from '@controller/lib/marketing/google-ads/presets'
import ConnectionPanel, { API } from './_components/ConnectionPanel'
import CampaignBuilder from './_components/CampaignBuilder'
import ConversionsView from './_components/ConversionsView'
import { CampaignsView, ChangesView, KeywordsView, OverviewView } from './_components/ReportViews'

type Tab = 'overview' | 'campaigns' | 'keywords' | 'conversions' | 'changes'
const TABS: Tab[] = ['overview', 'campaigns', 'keywords', 'conversions', 'changes']
const OAUTH_ERRORS = ['bad_state', 'not_configured', 'access_denied', 'missing_params']

/** Reads the Google sign-in result the callback put in the fragment, then clears it. */
function readFragment(): { code: string; state: string } | { error: string } | null {
  if (typeof window === 'undefined' || !window.location.hash) return null
  const p = new URLSearchParams(window.location.hash.slice(1))
  const code = p.get('ads_code')
  const state = p.get('ads_state')
  const error = p.get('ads_error')
  if (!code && !error) return null
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
  if (error) return { error }
  return code && state ? { code, state } : { error: 'missing_params' }
}

// Marketing > Google Ads: ecom's own account. Reports are read live from Google; every write is validated by Google,
// and only applied in live mode; campaigns are created paused.
export default function EcomGoogleAdsClient({ initialStatus, canWrite, youtubeVideo = null }: { initialStatus: EcomAdsStatus; canWrite: boolean; youtubeVideo?: string | null }) {
  const t = useTranslations('controller.marketing')
  const toast = useActionToast()
  const confirm = useConfirm()
  const [status, setStatus] = useState(initialStatus)
  const [oauthError, setOauthError] = useState<string | null>(null)
  const [finishing, setFinishing] = useState(false)
  const [tab, setTab] = useState<Tab>('overview')
  const [range, setRange] = useState(() => lastDays(30))
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  // Only the latest report lands: a fast tab or range change never shows an older answer.
  const seq = useRef(0)
  const [presets, setPresets] = useState<EcomAdsPreset[] | null>(null)
  const [building, setBuilding] = useState(false)
  const [initial, setInitial] = useState<{ presetId: string; videos?: string[] } | undefined>()
  const connected = status.connected && !status.needsAccount

  useEffect(() => {
    const f = readFragment()
    if (!f) return
    if ('error' in f) {
      setOauthError(OAUTH_ERRORS.includes(f.error) ? t(`googleAds.connect.errors.${f.error}`) : t('googleAds.connect.errors.generic', { error: f.error }))
      return
    }
    setFinishing(true)
    api(`${API}/callback`, { method: 'POST', json: f }).then(async r => {
      if (!r.ok) {
        setFinishing(false)
        return setOauthError(r.data.error ?? null)
      }
      const s = await api<EcomAdsStatus>(`${API}/connection`)
      setFinishing(false)
      if (s.ok) setStatus(s.data)
    })
  }, [t])

  const load = useCallback(
    (fresh = false) => {
      if (!connected || tab === 'conversions') return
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

  const openBuilder = useCallback(async (start?: { presetId: string; videos?: string[] }) => {
    if (!presets) {
      const r = await api<{ presets: EcomAdsPreset[] }>(`${API}/campaigns`)
      if (!r.ok) return toast.error(r.data.error ?? '')
      setPresets(r.data.presets)
    }
    setInitial(start)
    setTab('campaigns')
    setBuilding(true)
  }, [presets, toast])

  // Deep link from a Social post: open the video ad builder on that video, once.
  const deepLinked = useRef(false)
  useEffect(() => {
    if (!youtubeVideo || !connected || !canWrite || deepLinked.current) return
    deepLinked.current = true
    openBuilder({ presetId: 'ecom_youtube_video', videos: [youtubeVideo] })
  }, [youtubeVideo, connected, canWrite, openBuilder])

  const disconnect = async () => {
    const ok = await confirm({ title: t('googleAds.account.disconnect'), message: t('googleAds.account.disconnectConfirm'), confirmLabel: t('googleAds.account.disconnect'), variant: 'danger' })
    if (!ok) return
    const r = await api<EcomAdsStatus>(`${API}/connection`, { method: 'DELETE' })
    if (r.ok) setStatus(r.data)
    else toast.error(r.data.error ?? '')
  }

  const current = data?.tab === tab ? data.value : null

  return (
    <div className="space-y-4">
      {connected && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-foreground-secondary">
          <span className="font-medium text-foreground">{status.accountName || formatCid(status.customerId)}</span>
          <span>{formatCid(status.customerId)}</span>
          {status.testAccount && <Badge tone="blue">{t('googleAds.account.testAccount')}</Badge>}
          <Badge tone={status.writeMode === 'live' ? 'green' : 'amber'}>{status.writeMode === 'live' ? t('googleAds.account.live') : t('googleAds.account.validate')}</Badge>
          {canWrite && <IconButton icon={Unplug} label={t('googleAds.account.disconnect')} onClick={disconnect} />}
        </div>
      )}

      {connected && <p className="text-xs text-foreground-muted">{status.writeMode === 'live' ? t('googleAds.account.liveHint') : t('googleAds.account.validateHint')}</p>}

      {finishing && <p className="text-sm text-foreground-muted">{t('googleAds.connect.finishing')}</p>}

      {!connected && !finishing && <ConnectionPanel status={status} canWrite={canWrite} onStatus={setStatus} error={oauthError} />}

      {connected && (
        <TabActionsHost>
          <Tabs
            tabs={TABS.map(id => ({ id, label: t(`googleAds.tabs.${id}`) }))}
            value={tab}
            onChange={setTab}
            actions={
              <>
                {canWrite && <IconButton icon={Plus} label={t('googleAds.builder.new')} onClick={() => openBuilder()} />}
                <IconButton icon={RefreshCw} label={t('googleAds.range.refresh')} busy={loading} onClick={() => load(true)} />
              </>
            }
          />
          {tab !== 'conversions' && tab !== 'changes' && (
            <TabActionsPortal>
              <div className="flex flex-wrap items-center gap-2 text-xs text-foreground-muted">
                <RangePresets value={range} onChange={setRange} />
                <DatePicker value={range.from} max={range.to} onChange={v => v && setRange(r => ({ ...r, from: v }))} />
                {t('googleAds.range.to')}
                <DatePicker value={range.to} min={range.from} onChange={v => v && setRange(r => ({ ...r, to: v }))} />
              </div>
            </TabActionsPortal>
          )}

          <div className="mt-4 space-y-4">
            {building && presets && (
              <CampaignBuilder
                presets={presets}
                initial={initial}
                onClose={() => setBuilding(false)}
                onCreated={message => {
                  toast.success(message)
                  setBuilding(false)
                  setReload(n => n + 1)
                }}
              />
            )}
            {loadError && tab !== 'conversions' && (
              <p role="alert" className="text-sm text-red-600">
                {loadError}
              </p>
            )}
            <ListBusy nav={false} busy={loading && tab !== 'conversions'} dim={!!current}>
              {tab === 'conversions' ? (
                <ConversionsView canWrite={canWrite} />
              ) : !current ? (
                loading && <ListSkeleton kpis={tab === 'overview' ? 4 : 0} />
              ) : tab === 'overview' ? (
                <OverviewView data={current} />
              ) : tab === 'campaigns' ? (
                <CampaignsView
                  rows={current}
                  canWrite={canWrite}
                  onChanged={message => {
                    toast.success(message)
                    setReload(n => n + 1)
                  }}
                />
              ) : tab === 'keywords' ? (
                <KeywordsView data={current} />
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
