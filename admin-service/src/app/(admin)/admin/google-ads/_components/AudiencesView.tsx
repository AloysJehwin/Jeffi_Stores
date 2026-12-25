'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Loader2, RefreshCw, Target } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { count, humanize } from '@/lib/google-ads/format'
import type { AudiencesData, AudienceView } from '@/lib/google-ads/audiences/refresh'
import { useAdsManage } from './ManageContext'
import { Section } from './ReportViews'
import { Modal, btnGhost, btnPrimary, inputCls } from '@/components/admin/google-ads/fields'
import AdminSelect from '@/components/admin/AdminSelect'
import { useActionToast } from '@/components/admin/kit/toast'
import { Sk } from '@/components/admin/kit/skeleton'
import { DATE_TIME, statusText } from './skeletons'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

// Audiences tab: Customer Match lists built from the store's own customers.

const PARAM: Record<string, { key: 'days' | 'minOrders' | 'topPercent'; label: string } | null> = {
  repeat_buyers: { key: 'minOrders', label: 'minOrders' },
  lapsed: { key: 'days', label: 'noOrderDays' },
  high_value: { key: 'topPercent', label: 'topPercent' },
  recent_buyers: { key: 'days', label: 'orderedWithin' },
  b2b: null,
}

const SEGMENT_KEY: Record<string, string> = { repeat_buyers: 'repeatBuyers', lapsed: 'lapsed', high_value: 'highValue', recent_buyers: 'recentBuyers', b2b: 'b2b' }

// i18n-keys: admin.marketing.googleAds.audiences.segment.*
function segmentText(t: ReturnType<typeof useTranslations>, a: AudienceView, field: 'label' | 'description' | 'use') {
  const key = `googleAds.audiences.segment.${SEGMENT_KEY[a.segment]}.${field}`
  return t.has(key) ? t(key, a.params) : a[field]
}

async function post(body: unknown): Promise<{ ok: boolean; data: any }> {
  const r = await fetch('/api/admin/google-ads/audiences', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { ok: r.ok, data: await r.json().catch(() => ({})) }
}

const matchText = (a: AudienceView) =>
  a.matchRate != null ? `${a.matchRate}%` : a.matchRateRange ? humanize(a.matchRateRange.replace('MATCH_RATE_RANGE_', '')).replace(/ to /, '-') : '-'

export default function AudiencesView({ d: initial }: { d: AudiencesData }) {
  const t = useTranslations('admin.marketing')
  const canWrite = useCanWrite('google_ads')
  const manage = useAdsManage()
  const [d, setD] = useState<AudiencesData>(initial)
  const [busy, setBusy] = useState<string | null>(null)
  const toast = useActionToast()
  const setMsg = useCallback((b: { ok: boolean; text: string } | null) => b && toast.result(b), [toast])
  const [attach, setAttach] = useState<AudienceView | null>(null)
  const [agree, setAgree] = useState(false)
  useEffect(() => setD(initial), [initial])

  async function run(key: string, body: unknown, done?: (data: any) => string) {
    setBusy(key)
    setMsg(null)
    const { ok, data } = await post(body)
    setBusy(null)
    if (data?.data?.audiences) setD(data.data)
    if (!ok) setMsg({ ok: false, text: data.error || t('googleAds.manage.requestFailed') })
    else if (done) setMsg({ ok: true, text: done(data) })
  }

  const audiences = d.audiences ?? []
  const anyOn = audiences.some(a => a.enabled)

  return (
    <div className="space-y-5 max-md:space-y-4">
      <Section
        title={t('googleAds.sections.audiences')}
        action={
          canWrite && d.termsAcceptedAt ? (
            <IconButton
              icon={RefreshCw}
              label={t('googleAds.audiences.refreshNow')}
              busy={busy === 'refresh'}
              onClick={() =>
                run('refresh', { op: 'refresh' }, data => {
                  const r = data.run
                  if (r?.status === 'nothing_enabled') return t('googleAds.audiences.enableFirst')
                  const name = (id: string) => (SEGMENT_KEY[id] ? t(`googleAds.audiences.segmentName.${SEGMENT_KEY[id]}`) : id.replace(/_/g, ' '))
                  const done = (r?.segments ?? []).map((s: any) => `${name(s.segment)}: +${s.added} / -${s.removed}`).join(', ')
                  return `${t('googleAds.audiences.refreshResult', { status: statusText(t, r?.status, 'statusInline') })}${done ? `: ${done}` : ''}${r?.error ? ` (${r.error})` : ''}`
                })
              }
            />
          ) : undefined
        }
      >
        <div className="text-xs text-foreground-muted space-y-1 mb-4">
          <p>{t('googleAds.audiences.consentNote')}</p>
          <p>{t('googleAds.audiences.sizeNote', { min: d.minActiveMembers, days: d.membershipDays })}</p>
        </div>

        {!d.termsAcceptedAt && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm space-y-2 mb-4">
            <p>{t('googleAds.audiences.termsPrompt')}</p>
            {canWrite ? (
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} />
                  {t('googleAds.audiences.termsAccept')}
                </label>
                <button type="button" className={btnPrimary} disabled={!agree || busy === 'terms'} onClick={() => run('terms', { op: 'terms', accept: true })}>
                  {t('googleAds.audiences.accept')}
                </button>
              </div>
            ) : (
              <p className="text-foreground-muted">{t('googleAds.audiences.termsNoWrite')}</p>
            )}
          </div>
        )}


        <div className="overflow-x-auto">
          <table className="table-stack w-full text-sm">
            <thead>
              <tr className="border-b border-border-default text-xs text-foreground-muted text-start">
                <th className="py-2 px-2 font-medium">{t('googleAds.columns.list')}</th>
                <th className="py-2 px-2 font-medium">{t('googleAds.columns.on')}</th>
                <th className="py-2 px-2 font-medium text-end">{t('googleAds.columns.inSegment')}</th>
                <th className="py-2 px-2 font-medium text-end">{t('googleAds.columns.uploaded')}</th>
                <th className="py-2 px-2 font-medium text-end">{t('googleAds.columns.googleSize')}</th>
                <th className="py-2 px-2 font-medium text-end">{t('googleAds.columns.matchRate')}</th>
                <th className="py-2 px-2 font-medium">{t('googleAds.columns.lastRefresh')}</th>
                <th className="py-2 px-2" />
              </tr>
            </thead>
            <tbody>
              {audiences.map(a => (
                <AudienceRow
                  key={a.segment}
                  a={a}
                  canWrite={canWrite}
                  canAttach={!!manage && !!a.userList}
                  min={d.minActiveMembers}
                  busy={busy}
                  onSave={(enabled, params) => run(`s:${a.segment}`, { op: 'settings', segment: a.segment, enabled, params }, () => (enabled ? t('googleAds.audiences.savedRefresh') : t('googleAds.audiences.saved')))}
                  onAttach={() => setAttach(a)}
                />
              ))}
            </tbody>
          </table>
        </div>
        {!anyOn && <p className="text-xs text-foreground-muted mt-2">{t('googleAds.audiences.noneOn')}</p>}
      </Section>
      {attach && <AttachDialog a={attach} campaigns={d.campaigns ?? []} onClose={() => setAttach(null)} />}
    </div>
  )
}

function AudienceRow({
  a,
  canWrite,
  canAttach,
  min,
  busy,
  onSave,
  onAttach,
}: {
  a: AudienceView
  canWrite: boolean
  canAttach: boolean
  min: number
  busy: string | null
  onSave: (enabled: boolean, params: Record<string, number>) => void
  onAttach: () => void
}) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const sf = useStoreFormatters()
  const label = segmentText(t, a, 'label')
  const p = PARAM[a.segment]
  const [value, setValue] = useState(p ? String(a.params[p.key] ?? '') : '')
  const small = a.userList && (a.sizeForSearch ?? 0) < min && (a.sizeForDisplay ?? 0) < min
  const params = p && value.trim() !== '' && Number.isFinite(Number(value)) ? { [p.key]: Number(value) } : {}
  return (
    <tr className="border-b border-border-default/60 last:border-0 align-top">
      <td className="py-2 px-2 max-w-sm">
        <p className="font-medium">{label}</p>
        <p className="text-xs text-foreground-muted">{segmentText(t, a, 'description')}</p>
        <p className="text-xs text-foreground-muted">{segmentText(t, a, 'use')}</p>
        {p && canWrite && (
          <label className="text-xs text-foreground-muted flex items-center gap-2 mt-1">
            {t(`googleAds.audiences.params.${p.label}`)}
            <input className={`${inputCls} !w-24`} type="number" value={value} onChange={e => setValue(e.target.value)} />
          </label>
        )}
        {!a.available && <p className="text-xs text-foreground-muted mt-1">{t('googleAds.audiences.noBusiness')}</p>}
        {small && <p className="text-xs text-amber-600 mt-1">{t('googleAds.audiences.belowMinimum', { min })}</p>}
        {a.lastError && <p className="[overflow-wrap:anywhere] text-xs text-red-500 mt-1">{a.lastError}</p>}
      </td>
      <td data-label={t('googleAds.columns.on')} className="py-2 px-2">
        <input
          type="checkbox"
          aria-label={t('googleAds.audiences.turnOn', { name: label })}
          checked={a.enabled}
          disabled={!canWrite || busy === `s:${a.segment}` || (!a.available && !a.enabled)}
          onChange={e => onSave(e.target.checked, params)}
        />
        {canWrite && p && String(a.params[p.key] ?? '') !== value && (
          <button type="button" className="block text-xs text-accent-500 mt-1" onClick={() => onSave(a.enabled, params)}>
            {tc('actions.save')}
          </button>
        )}
      </td>
      <td data-label={t('googleAds.columns.inSegment')} className="py-2 px-2 text-end tabular-nums">{count(a.inSegment)}</td>
      <td data-label={t('googleAds.columns.uploaded')} className="py-2 px-2 text-end tabular-nums">{count(a.members)}</td>
      <td data-label={t('googleAds.columns.googleSize')} className="py-2 px-2 text-end tabular-nums">
        {a.userList ? `${count(a.sizeForSearch)} / ${count(a.sizeForDisplay)}` : '-'}
        {a.eligibleForSearch === false && <p className="text-[11px] text-foreground-muted">{t('googleAds.audiences.notEligibleSearch')}</p>}
      </td>
      <td data-label={t('googleAds.columns.matchRate')} className="py-2 px-2 text-end">{matchText(a)}</td>
      <td data-label={t('googleAds.columns.lastRefresh')} className="py-2 px-2 text-xs text-foreground-muted whitespace-nowrap">
        {a.lastRefreshAt ? sf.date(a.lastRefreshAt, DATE_TIME) : t('googleAds.reports.never')}
        {a.lastRefreshStatus && <p>{statusText(t, a.lastRefreshStatus)}{a.lastRefreshStatus === 'success' ? ` (+${a.added} / -${a.removed})` : ''}</p>}
      </td>
      <td className="py-2 px-2">{canAttach && <IconButton icon={Target} label={t('googleAds.audiences.useInCampaign')} size="sm" onClick={onAttach} />}</td>
    </tr>
  )
}

const MODES: Record<string, string[]> = {
  search: ['observation', 'targeting', 'exclusion'],
  pmax: ['signal'],
}

function AttachDialog({ a, campaigns, onClose }: { a: AudienceView; campaigns: AudiencesData['campaigns']; onClose: () => void }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const m = useAdsManage()
  const [campaignId, setCampaignId] = useState(campaigns[0]?.campaignId ?? '')
  const campaign = campaigns.find(c => c.campaignId === campaignId)
  const pmax = campaign?.channelType === 'PERFORMANCE_MAX'
  const modes = pmax ? MODES.pmax : MODES.search
  const [mode, setMode] = useState(a.segment === 'recent_buyers' ? 'exclusion' : 'observation')
  const [groups, setGroups] = useState<{ assetGroupId: string; name: string }[] | null>(null)
  const [assetGroupId, setAssetGroupId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const effectiveMode = modes.includes(mode) ? mode : modes[0]

  useEffect(() => {
    if (!pmax || !campaignId) return
    setGroups(null)
    fetch(`/api/admin/google-ads/audiences?assetGroups=${campaignId}`, { credentials: 'include' })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || t('googleAds.audiences.loadGroupsFailed'))
        setGroups(j.assetGroups ?? [])
        setAssetGroupId(j.assetGroups?.[0]?.assetGroupId ?? '')
      })
      .catch(e => setError(e.message))
  }, [pmax, campaignId, t])

  async function apply() {
    if (!m) return
    setBusy(true)
    const ok = await m.run(
      { action: 'audience.attach', segment: a.segment, campaignId, mode: effectiveMode, ...(pmax ? { assetGroupId } : {}) },
      `aud:${a.segment}`
    )
    setBusy(false)
    if (ok) onClose()
  }

  return (
    <Modal
      title={t('googleAds.audiences.useTitle', { name: segmentText(t, a, 'label') })}
      onClose={onClose}
      footer={
        <>
          {error && <span className="[overflow-wrap:anywhere] text-xs text-red-500 me-auto">{error}</span>}
          <button type="button" className={btnGhost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <button type="button" className={btnPrimary} disabled={busy || !campaignId || (pmax && !assetGroupId)} onClick={apply}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} {t('googleAds.audiences.addToCampaign')}
          </button>
        </>
      }
    >
      {campaigns.length === 0 ? (
        <p className="text-sm text-foreground-muted">{t('googleAds.audiences.noCampaigns')}</p>
      ) : (
        <>
          <label className="text-sm block space-y-1">
            <span className="block text-foreground-muted text-xs">{t('googleAds.columns.campaign')}</span>
            <AdminSelect md
              className="w-full"
              value={campaignId}
              onChange={setCampaignId}
              options={campaigns.map(c => ({ value: c.campaignId, label: `${c.name} (${humanize(c.channelType)})` }))}
              ariaLabel={t('googleAds.columns.campaign')}
            />
          </label>
          {pmax && (
            <label className="text-sm block space-y-1">
              <span className="block text-foreground-muted text-xs">{t('googleAds.audiences.assetGroup')}</span>
              {groups == null ? (
                <Sk className="h-control rounded-lg" />
              ) : (
                <AdminSelect md
                  className="w-full"
                  value={assetGroupId}
                  onChange={setAssetGroupId}
                  options={groups.map(g => ({ value: g.assetGroupId, label: g.name }))}
                  ariaLabel={t('googleAds.audiences.assetGroup')}
                />
              )}
            </label>
          )}
          <fieldset className="space-y-2">
            {modes.map(x => (
              <label key={x} className="flex items-start gap-2 text-sm">
                <input type="radio" name="mode" checked={effectiveMode === x} onChange={() => setMode(x)} className="mt-1" />
                <span>
                  <span className="font-medium">{t(`googleAds.audiences.modes.${x}.label`)}</span>
                  <span className="block text-xs text-foreground-muted">{t(`googleAds.audiences.modes.${x}.hint`)}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="text-xs text-foreground-muted">{t('googleAds.audiences.checkNote')}</p>
        </>
      )}
    </Modal>
  )
}
