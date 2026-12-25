'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { codeLabel } from '@/lib/i18n/code-label'
import { useActionToast } from '@/components/admin/kit/toast'
import { FlaskConical, Loader2, RefreshCw } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import IconButton from '@/components/ui/IconButton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { STRATEGIES_FOR, type BidStrategy, type CampaignType } from '@/lib/google-ads/campaign-spec'
import { experimentProblems, isSignificant, type ExperimentAction, type ExperimentSpec, type MetricResult } from '@/lib/google-ads/experiment-spec'
import type { ExperimentView } from '@/lib/google-ads/experiments-read'
import { money } from '@/lib/google-ads/format'
import { Empty, Section } from './ReportViews'
import { errorText, postJson } from './ManageContext'
import { Field, btnGhost, btnPrimary, inputCls } from '@/components/admin/google-ads/fields'

// Campaign experiments: a trial copy of a Search or Display campaign with another bid strategy or
// target on a share of its traffic, results per arm as Google reports them, and end / promote /
// graduate. Creating and acting needs google_ads_campaigns:write (Pro and up).

interface CampaignOption {
  campaignId: string
  name: string
  channelType: string | null
  biddingStrategy: string | null
  status: string | null
}

interface Data {
  experiments: ExperimentView[]
  campaigns: CampaignOption[]
}

// i18n-keys: admin.marketing.googleAds.experiments.strategy.*
// i18n-keys: admin.marketing.googleAds.experiments.metrics.*
// i18n-keys: admin.marketing.googleAds.experiments.actions.*
// i18n-keys: admin.marketing.googleAds.experiments.confirm.*
const STRATEGY_KEY: Record<BidStrategy, string> = {
  MAXIMIZE_CONVERSIONS: 'maximizeConversions',
  MAXIMIZE_CONVERSION_VALUE: 'maximizeConversionValue',
  MANUAL_CPC: 'manualCpc',
  MAXIMIZE_CLICKS: 'maximizeClicks',
}

const fmt = (v: number | null, m: MetricResult, currency: string) =>
  v == null ? '-' : m.money ? money(v, currency) : formatNumber(v, { maximumFractionDigits: 2 })

export default function ExperimentsView({ d, currency }: { d: Data; currency: string }) {
  const t = useTranslations('admin.marketing')
  const canManage = useCanWrite('google_ads_campaigns')
  const [data, setData] = useState<Data>({ experiments: d?.experiments ?? [], campaigns: d?.campaigns ?? [] })
  const [busy, setBusy] = useState<string | null>(null)
  const toastN = useActionToast()
  const setNotice = (r: { ok: boolean; text: string } | null) => r && toastN.result(r)

  async function refresh() {
    setBusy('refresh')
    const r = await fetch('/api/admin/google-ads/manage/experiments', { credentials: 'include' })
    const body = await r.json().catch(() => ({}))
    setBusy(null)
    if (!r.ok) return setNotice({ ok: false, text: body.error || t('googleAds.experiments.readFailed') })
    setData(body)
  }

  async function act(e: ExperimentView, action: ExperimentAction, dailyBudget?: number) {
    setBusy(`${e.experimentId}:${action}`)
    setNotice(null)
    const { ok, data: res } = await postJson(`/api/admin/google-ads/manage/experiments/${e.experimentId}`, { action, dailyBudget })
    setBusy(null)
    setNotice({ ok, text: ok ? res.summary : errorText(res, t('googleAds.manage.rejected')) })
    if (ok) await refresh()
  }

  return (
    <div className="space-y-5 max-md:space-y-4">
      <Section
        title={t('googleAds.experiments.titleCount', { count: data.experiments.length })}
        action={<IconButton icon={RefreshCw} label={t('googleAds.experiments.refresh')} busy={busy === 'refresh'} onClick={refresh} />}
      >
        {!data.experiments.length ? (
          <Empty msg={t('googleAds.experiments.empty')} />
        ) : (
          <div className="space-y-4">
            {data.experiments.map(e => (
              <ExperimentCard key={e.experimentId} e={e} currency={currency} canManage={canManage} busy={busy} onAction={act} />
            ))}
          </div>
        )}
      </Section>
      {canManage ? (
        <NewExperiment campaigns={data.campaigns} onCreated={refresh} />
      ) : (
        <p className="text-sm text-foreground-muted">{t('googleAds.experiments.proOnly')}</p>
      )}
    </div>
  )
}

function ExperimentCard({
  e,
  currency,
  canManage,
  busy,
  onAction,
}: {
  e: ExperimentView
  currency: string
  canManage: boolean
  busy: string | null
  onAction: (e: ExperimentView, a: ExperimentAction, budget?: number) => void
}) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const [confirm, setConfirm] = useState<ExperimentAction | null>(null)
  const [budget, setBudget] = useState('')
  const live = e.status === 'ENABLED' || e.status === 'INITIATED'
  const done = e.status === 'PROMOTED' || e.status === 'GRADUATED' || e.status === 'HALTED'
  const metricLabel = (m: MetricResult) => (t.has(`googleAds.experiments.metrics.${m.key}`) ? t(`googleAds.experiments.metrics.${m.key}`) : m.label)
  return (
    <div className="rounded-xl border border-border-default p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-foreground flex items-center gap-2 break-words">
            <FlaskConical className="w-4 h-4 shrink-0 text-accent-600" /> <span className="min-w-0 [overflow-wrap:anywhere]">{e.name}</span>
          </p>
          <p className="text-xs text-foreground-muted mt-0.5">
            {codeLabel(t, 'googleAds.enums.experimentStatus', e.status, '-')}
            {e.promoteStatus && e.promoteStatus !== 'UNSPECIFIED' ? ` · ${t('googleAds.experiments.promotion', { status: codeLabel(t, 'googleAds.enums.promoteStatus', e.promoteStatus).toLowerCase() })}` : ''} · {e.baseCampaignName || t('googleAds.experiments.campaignId', { id: e.baseCampaignId ?? '-' })}
            {e.trafficSplit != null ? ` · ${t('googleAds.experiments.trialGets', { pct: e.trafficSplit })}` : ''}
            {e.startDate && e.endDate
              ? ` · ${t('googleAds.reports.dateRange', { from: e.startDate, to: e.endDate })}`
              : e.startDate
                ? ` · ${e.startDate}`
                : e.endDate
                  ? ` ${t('googleAds.experiments.until', { date: e.endDate })}`
                  : ''}
          </p>
          {e.change && (
            <p className="text-xs text-foreground-secondary mt-0.5">
              {t('googleAds.experiments.trialStrategy', { strategy: STRATEGY_KEY[e.change.strategy] ? t(`googleAds.experiments.strategy.${STRATEGY_KEY[e.change.strategy]}`) : e.change.strategy })}
              {e.change.targetCpa ? `, ${t('googleAds.experiments.targetCpaValue', { amount: money(e.change.targetCpa, currency) })}` : ''}
              {e.change.targetRoas ? `, ${t('googleAds.experiments.targetRoasValue', { pct: Math.round(e.change.targetRoas * 100) })}` : ''}
            </p>
          )}
        </div>
        {canManage && live && !confirm && (
          <div className="flex flex-wrap gap-2">
            {(['promote', 'graduate', 'end'] as const).map(a => (
              <button key={a} type="button" className={btnGhost} disabled={!!busy} onClick={() => setConfirm(a)}>
                {t(`googleAds.experiments.actions.${a}`)}
              </button>
            ))}
          </div>
        )}
      </div>
      {confirm && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm space-y-2">
          <p>{t(`googleAds.experiments.confirm.${confirm}`)}</p>
          {confirm === 'graduate' && (
            <Field label={t('googleAds.experiments.graduateBudget')}>
              <input className={`${inputCls} max-w-xs`} inputMode="decimal" value={budget} onChange={ev => setBudget(ev.target.value)} />
            </Field>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              className={btnPrimary}
              disabled={!!busy || (confirm === 'graduate' && !(Number(budget) >= 1))}
              onClick={() => {
                onAction(e, confirm, confirm === 'graduate' ? Number(budget) : undefined)
                setConfirm(null)
              }}
            >
              {busy?.startsWith(e.experimentId) && <Loader2 className="w-4 h-4 animate-spin" />} {t(`googleAds.experiments.actions.${confirm}`)}
            </button>
            <button type="button" className={btnGhost} onClick={() => setConfirm(null)}>
              {tc('actions.cancel')}
            </button>
          </div>
        </div>
      )}
      {e.asyncErrors.length > 0 && (
        <ul className="text-xs text-red-600 dark:text-red-400 list-disc ps-5">
          {e.asyncErrors.map((m, i) => (
            <li key={i}>{m}</li>
          ))}
        </ul>
      )}
      {e.results.length ? (
        <div className="overflow-x-auto">
          <table className="table-stack w-full text-sm">
            <thead>
              <tr className="text-start text-xs text-foreground-muted">
                <th className="py-1 pe-3">{t('googleAds.experiments.cols.metric')}</th>
                <th className="py-1 pe-3 text-end">{t('googleAds.experiments.cols.base')}</th>
                <th className="py-1 pe-3 text-end">{t('googleAds.experiments.cols.trial')}</th>
                <th className="py-1 pe-3 text-end">{t('googleAds.experiments.cols.difference')}</th>
                <th className="py-1 text-end">{t('googleAds.experiments.cols.significance')}</th>
              </tr>
            </thead>
            <tbody>
              {e.results.map(m => (
                <tr key={m.key} className="border-t border-border-default/60">
                  <td className="py-1 pe-3">{metricLabel(m)}</td>
                  <td data-label={t('googleAds.experiments.cols.base')} className="py-1 pe-3 text-end tabular-nums">{fmt(m.control, m, currency)}</td>
                  <td data-label={t('googleAds.experiments.cols.trial')} className="py-1 pe-3 text-end tabular-nums">{fmt(m.treatment, m, currency)}</td>
                  <td data-label={t('googleAds.experiments.cols.difference')} className="py-1 pe-3 text-end tabular-nums">
                    {m.estimate == null ? '-' : `${m.estimate > 0 ? '+' : ''}${fmt(m.estimate, m, currency)}${m.margin != null ? ` ± ${fmt(m.margin, m, currency)}` : ''}`}
                  </td>
                  <td data-label={t('googleAds.experiments.cols.significance')} className="py-1 text-end text-xs">
                    {m.pValue == null ? '-' : isSignificant(m) ? <span className="text-green-700 dark:text-green-400 font-medium">{t('googleAds.experiments.significant', { p: m.pValue.toFixed(3) })}</span> : t('googleAds.experiments.notYet', { p: m.pValue.toFixed(3) })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        !done && <p className="text-xs text-foreground-muted">{t('googleAds.experiments.noResults')}</p>
      )}
    </div>
  )
}

function NewExperiment({ campaigns, onCreated }: { campaigns: CampaignOption[]; onCreated: () => void }) {
  const t = useTranslations('admin.marketing')
  const [campaignId, setCampaignId] = useState('')
  const [name, setName] = useState('')
  const [split, setSplit] = useState('50')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [strategy, setStrategy] = useState<BidStrategy>('MAXIMIZE_CONVERSIONS')
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState<'preview' | 'create' | null>(null)
  const toast = useActionToast()
  const setResult = (r: { ok: boolean; text: string } | null) => r && toast.result(r)
  const today = new Date().toISOString().slice(0, 10)
  const base = campaigns.find(c => c.campaignId === campaignId)
  const strategies = base ? STRATEGIES_FOR[(base.channelType ?? 'SEARCH') as CampaignType] ?? [] : []

  const spec: ExperimentSpec = useMemo(() => {
    const n = Number(target)
    return {
      campaignId,
      name: name.trim(),
      trafficSplit: Math.round(Number(split)) || 50,
      startDate: startDate || null,
      endDate: endDate || null,
      change: {
        strategy,
        targetCpa: strategy === 'MAXIMIZE_CONVERSIONS' && n > 0 ? n : null,
        targetRoas: strategy === 'MAXIMIZE_CONVERSION_VALUE' && n > 0 ? n / 100 : null,
      },
    }
  }, [campaignId, name, split, startDate, endDate, strategy, target])
  const problems = useMemo(() => {
    if (!campaignId) return [t('googleAds.experiments.pickCampaign')]
    const out = experimentProblems(spec, base ? { channelType: base.channelType, biddingStrategyType: base.biddingStrategy, targetCpa: null, targetRoas: null } : null)
    if (!spec.name) out.push(t('googleAds.experiments.nameProblem'))
    if (spec.trafficSplit < 1 || spec.trafficSplit > 99) out.push(t('googleAds.experiments.shareProblem'))
    return out
  }, [spec, base, campaignId, t])

  async function send(preview: boolean) {
    setBusy(preview ? 'preview' : 'create')
    setResult(null)
    const { ok, data } = await postJson('/api/admin/google-ads/manage/experiments', { spec, preview })
    setBusy(null)
    if (!ok) return setResult({ ok: false, text: errorText(data, t('googleAds.experiments.rejected')) })
    setResult({ ok: true, text: preview ? t('googleAds.experiments.previewOk') : t('googleAds.experiments.created') })
    if (!preview) onCreated()
  }

  return (
    <Section title={t('googleAds.sections.newExperiment')}>
      <div className="space-y-3">
        <p className="text-xs text-foreground-muted">{t('googleAds.experiments.intro')}</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <AdminSelect
            label={t('googleAds.experiments.campaignField')}
            value={campaignId}
            placeholder={t('googleAds.experiments.pickCampaign')}
            options={campaigns.map(c => ({ value: c.campaignId, label: `${c.name} (${codeLabel(t, 'googleAds.enums.campaignType', c.channelType, '-')}, ${codeLabel(t, 'googleAds.enums.bidding', c.biddingStrategy, '-')})` }))}
            onChange={v => {
              setCampaignId(v)
              const c = campaigns.find(x => x.campaignId === v)
              const list = STRATEGIES_FOR[(c?.channelType ?? 'SEARCH') as CampaignType] ?? []
              if (!list.includes(strategy)) setStrategy(list[0] ?? 'MAXIMIZE_CONVERSIONS')
            }}
          />
          <Field label={t('googleAds.experiments.name')}>
            <input className={inputCls} value={name} onChange={e => setName(e.target.value)} placeholder={t('googleAds.experiments.namePlaceholder')} />
          </Field>
          <AdminSelect
            label={t('googleAds.experiments.trialBidStrategy')}
            value={strategy}
            options={(strategies.length ? strategies : (['MAXIMIZE_CONVERSIONS'] as BidStrategy[])).map(s => ({ value: s, label: t(`googleAds.experiments.strategy.${STRATEGY_KEY[s]}`) }))}
            onChange={v => setStrategy(v as BidStrategy)}
          />
          {(strategy === 'MAXIMIZE_CONVERSIONS' || strategy === 'MAXIMIZE_CONVERSION_VALUE') && (
            <Field label={strategy === 'MAXIMIZE_CONVERSIONS' ? t('googleAds.experiments.targetCpaOptional') : t('googleAds.experiments.targetRoasOptional')}>
              <input className={inputCls} inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)} />
            </Field>
          )}
          <Field label={t('googleAds.experiments.shareField')}>
            <input className={inputCls} inputMode="numeric" value={split} onChange={e => setSplit(e.target.value)} />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Field label={t('googleAds.experiments.startOptional')}>
              <DatePicker value={startDate} min={today} clearable onChange={v => setStartDate(v)} placeholder={t('googleAds.experiments.now')} />
            </Field>
            <Field label={t('googleAds.experiments.endOptional')}>
              <DatePicker value={endDate} min={startDate || today} clearable onChange={v => setEndDate(v)} placeholder={t('googleAds.experiments.campaignEnd')} />
            </Field>
          </div>
        </div>
        {!campaigns.length && <p className="text-xs text-foreground-muted">{t('googleAds.experiments.noCampaigns')}</p>}
        {campaignId && problems.length > 0 && (
          <ul className="text-xs text-red-600 dark:text-red-400 list-disc ps-5">
            {problems.map(p => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnGhost} disabled={!!busy || problems.length > 0} onClick={() => send(true)}>
            {busy === 'preview' && <Loader2 className="w-4 h-4 animate-spin" />} {t('googleAds.experiments.checkWithGoogle')}
          </button>
          <button type="button" className={btnPrimary} disabled={!!busy || problems.length > 0} onClick={() => send(false)}>
            {busy === 'create' && <Loader2 className="w-4 h-4 animate-spin" />} {t('googleAds.experiments.createSchedule')}
          </button>
        </div>
      </div>
    </Section>
  )
}
