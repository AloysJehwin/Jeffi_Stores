'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit/toast'
import { Ban, KeyRound, Plus, RefreshCw, RotateCcw, ShieldCheck, Upload } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { money, count, pct, humanize, formatCid } from '@/lib/google-ads/format'
import {
  SERVER_ACTION_NAME,
  UPLOAD_STATUSES,
  type ConversionAuth,
  type ConversionsSummary,
  type DataManagerRequest,
  type GoogleConversionAction,
  type GoogleConversionsData,
  type OfflineDiagnostics,
  type ReasonCount,
  type RequestStatus,
  type UploadApi,
  type UploadLog,
  type UploadRow,
  type UploadStatus,
} from '@/lib/google-ads/conversions/types'
import { Section, Empty, Table } from './ReportViews'
import { DataTable } from '@/components/admin/kit/data-table'
import { fetchJson } from '@/components/admin/kit/infinite'
import { usePagedList } from '@/components/admin/kit/pager'
import { LoadingLines, LoadingTable } from '@/components/admin/kit/skeleton'
import { conversionActionColumns, statusText, uploadLogColumns } from './skeletons'
import { useListSort } from '@/components/admin/kit/list-sort'
import type { Formatters } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { LabelRow, sizeOf, useOwnCard } from '@/components/admin/kit/own-card'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

// Server-side purchase conversions: where they upload, Google's view of the account, and the queue.

const STATUS_TONE: Record<UploadStatus, 'green' | 'amber' | 'red' | 'muted'> = {
  uploaded: 'green',
  pending: 'amber',
  failed: 'red',
  skipped: 'muted',
}

const Badge = ({ children, tone = 'muted' }: { children: React.ReactNode; tone?: 'red' | 'amber' | 'green' | 'muted' }) => {
  const cls = {
    red: 'bg-red-500/10 text-red-600 dark:text-red-400',
    amber: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
    green: 'bg-green-500/10 text-green-700 dark:text-green-400',
    muted: 'bg-surface-secondary text-foreground-muted',
  }[tone]
  return <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${cls}`}>{children}</span>
}

type T = ReturnType<typeof useTranslations>
const when = (iso: string | null | undefined, sf: Formatters) => (iso ? sf.date(iso, { dateStyle: 'medium', timeStyle: 'short' }) : '-')
const actionId = (resource: string | null | undefined) => String(resource ?? '').split('/').pop() || '-'
const reasonLabel = (r: string) => humanize(r.replace(/^PROCESSING_(ERROR|WARNING)_(REASON_)?/, ''))
const reasons = (list: ReasonCount[]) => list.map(c => `${reasonLabel(c.reason)} x${c.count}`).join(', ')

// i18n-keys: admin.marketing.googleAds.conversions.request.*
const REQUEST_LABEL: Record<RequestStatus, { key: string; tone: 'green' | 'amber' | 'red' | 'muted' }> = {
  PROCESSING: { key: 'processing', tone: 'amber' },
  SUCCESS: { key: 'accepted', tone: 'green' },
  PARTIAL_SUCCESS: { key: 'partlyRejected', tone: 'amber' },
  FAILED: { key: 'rejected', tone: 'red' },
  UNKNOWN: { key: 'noStatus', tone: 'muted' },
  TIMED_OUT: { key: 'noStatus', tone: 'muted' },
}
const RECONNECT_URL = '/api/admin/integrations/google-ads/connect?reconnect=1'

async function send(t: T, url: string, method: 'POST' | 'DELETE', body?: unknown) {
  const r = await fetch(url, {
    method,
    credentials: 'include',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || t('googleAds.manage.requestFailed'))
  return d
}

export default function ConversionsView({ d, currency, range }: { d: ConversionsSummary; currency: string; range?: { from: string; to: string } }) {
  const t = useTranslations('admin.marketing')
  const sf = useStoreFormatters()
  const canWrite = useCanWrite('google_ads')
  const [summary, setSummary] = useState(d)
  const [google, setGoogle] = useState<GoogleConversionsData | null>(null)
  const [googleError, setGoogleError] = useState<string | null>(null)
  const toast = useActionToast()
  const setBanner = useCallback((b: { ok: boolean; text: string } | null) => b && toast.result(b), [toast])
  const [busy, setBusy] = useState<string | null>(null)
  const [primary, setPrimary] = useState(!d.browserConversion)
  const [logKey, setLogKey] = useState(0)
  const [requests, setRequests] = useState<DataManagerRequest[] | null>(null)
  const [requestsError, setRequestsError] = useState<string | null>(null)

  useEffect(() => setSummary(d), [d])

  const loadGoogle = useCallback(() => {
    setGoogleError(null)
    fetch('/api/admin/google-ads/conversions/google', { credentials: 'include' })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || t('googleAds.conversions.unreachable'))
        setGoogle(j)
      })
      .catch(e => setGoogleError(e.message))
  }, [t])
  useEffect(() => {
    if (summary.available) loadGoogle()
  }, [loadGoogle, summary.available])

  const loadRequests = useCallback((quiet = false) => {
    fetch('/api/admin/google-ads/conversions/requests', { credentials: 'include' })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || t('googleAds.conversions.requestsFailed'))
        setRequestsError(null)
        setRequests(j.requests ?? [])
      })
      .catch(e => !quiet && setRequestsError(e.message))
  }, [t])
  useEffect(() => {
    if (summary.available) loadRequests()
  }, [loadRequests, summary.available, logKey])
  useLiveRefresh(() => summary.available && loadRequests(true))

  const refreshSummary = useCallback(async () => {
    const qs = new URLSearchParams({ tab: 'conversions', from: summary.range.from, to: summary.range.to })
    const r = await fetch(`/api/admin/google-ads/report?${qs}`, { credentials: 'include' })
    const j = await r.json().catch(() => ({}))
    if (r.ok && j.data) setSummary(j.data)
  }, [summary.range.from, summary.range.to])

  async function run(kind: string, fn: () => Promise<string>) {
    setBusy(kind)
    setBanner(null)
    try {
      setBanner({ ok: true, text: await fn() })
    } catch (e: any) {
      setBanner({ ok: false, text: e.message })
    } finally {
      setBusy(null)
      await refreshSummary()
      setLogKey(k => k + 1)
    }
  }

  const create = () =>
    run('create', async () => {
      const r = await send(t, '/api/admin/google-ads/conversions/action', 'POST', { mode: 'create', primary })
      loadGoogle()
      return r.created ? t('googleAds.conversions.createdAction', { name: r.action.name }) : t('googleAds.conversions.usingExisting', { name: r.action.name })
    })
  const choose = (a: GoogleConversionAction) =>
    run(`use-${a.id}`, async () => {
      await send(t, '/api/admin/google-ads/conversions/action', 'POST', { mode: 'select', resourceName: a.resourceName })
      return t('googleAds.conversions.nowUploadTo', { name: a.name })
    })
  const stop = () =>
    run('stop', async () => {
      await send(t, '/api/admin/google-ads/conversions/action', 'DELETE')
      return t('googleAds.conversions.stopped')
    })
  const uploadNow = () =>
    run('upload', async () => {
      const r = await send(t, '/api/admin/google-ads/conversions/upload', 'POST')
      if (r.status === 'not_configured') return t('googleAds.conversions.chooseFirst')
      if (r.error) throw new Error(r.error)
      return t('googleAds.conversions.uploadResult', { uploaded: r.uploaded, retrying: r.retrying, failed: r.failed, skipped: r.skipped })
    })
  const setApi = (uploadApi: UploadApi) =>
    run('api', async () => {
      await send(t, '/api/admin/google-ads/conversions/settings', 'POST', { uploadApi })
      return uploadApi === 'ads_api' ? t('googleAds.conversions.nowAdsApi') : t('googleAds.conversions.nowDataManager')
    })
  const checkSetup = () =>
    run('check', async () => {
      const r = await send(t, '/api/admin/google-ads/conversions/check', 'POST')
      if (!r.ok) throw new Error(r.message)
      if (!r.warnings?.length) return r.message
      return t('googleAds.conversions.checkWarnings', { message: r.message, warnings: r.warnings.map((w: any) => w.description || w.reason).join('; ') })
    })
  const retry = (ids?: number[]) =>
    run(ids ? `retry-${ids[0]}` : 'retry', async () => {
      const r = await send(t, '/api/admin/google-ads/conversions/retry', 'POST', ids ? { ids } : {})
      return t('googleAds.conversions.retried', { count: r.retried })
    })

  if (!summary.available) {
    return (
      <Section title={t('googleAds.conversions.title')}>
        <p className="text-sm text-foreground-muted">{t('googleAds.conversions.needsUpdate')}</p>
      </Section>
    )
  }

  const cfg = summary.config
  const active = !!cfg.action && cfg.matchesAccount
  const dataManager = cfg.uploadApi !== 'ads_api'
  const uploadActions = (google?.actions ?? []).filter(a => a.type === 'UPLOAD_CLICKS' && a.status === 'ENABLED')

  return (
    <div className="space-y-5 max-md:space-y-4">
      <Section
        title={t('googleAds.sections.serverPurchases')}
        action={
          canWrite && active ? (
            <div className="flex items-center gap-1">
              {dataManager && (
                <IconButton icon={ShieldCheck} label={t('googleAds.conversions.checkSetup')} size="sm" busy={busy === 'check'} onClick={checkSetup} />
              )}
              <IconButton icon={Upload} label={t('googleAds.conversions.uploadNow')} size="sm" busy={busy === 'upload'} onClick={uploadNow} />
              <IconButton icon={Ban} label={t('googleAds.conversions.stopUploading')} size="sm" variant="danger" busy={busy === 'stop'} onClick={stop} />
            </div>
          ) : undefined
        }
      >
        <div className="space-y-3 text-sm">
          {dataManager && <AccessNote auth={summary.auth} canWrite={canWrite} />}
          {active ? (
            <p>
              {t.rich('googleAds.conversions.uploadingTo', {
                b: c => <b>{c}</b>,
                muted: c => <span className="text-foreground-muted">{c}</span>,
                name: cfg.actionName || t('googleAds.conversions.fallbackAction'),
                id: actionId(cfg.action),
                account: formatCid(cfg.owner),
                date: when(cfg.setAt, sf),
              })}
            </p>
          ) : cfg.action ? (
            <p className="text-amber-700 dark:text-amber-400">
              {t('googleAds.conversions.otherAccount', { name: cfg.actionName ?? '', account: formatCid(cfg.account), connected: formatCid(cfg.connectedCustomer) })}
            </p>
          ) : (
            <p className="text-foreground-secondary">{t('googleAds.conversions.noAction')}</p>
          )}

          {canWrite && !active && (
            <div className="rounded-lg border border-border-default p-3 space-y-2">
              <p>{t.rich('googleAds.conversions.createHint', { b: c => <b>{c}</b>, name: SERVER_ACTION_NAME })}</p>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={primary} onChange={e => setPrimary(e.target.checked)} />
                {t('googleAds.conversions.primaryBidding')}
                {summary.browserConversion && (
                  <span className="text-xs text-foreground-muted">{t('googleAds.conversions.offByDefault')}</span>
                )}
              </label>
              <button
                type="button"
                onClick={create}
                disabled={busy === 'create'}
                className="control-sm bg-accent-500 font-medium text-white hover:bg-accent-600 disabled:opacity-60"
              >
                <Plus className="w-3.5 h-3.5" />
                {busy === 'create' ? t('googleAds.conversions.creating') : t('googleAds.conversions.createButton', { name: SERVER_ACTION_NAME })}
              </button>
            </div>
          )}

          <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-xs text-foreground-secondary space-y-1">
            <p className="font-medium text-foreground">{t('googleAds.conversions.dedupeTitle')}</p>
            <p>{t('googleAds.conversions.dedupeBody')}</p>
          </div>

          {active && <ApiChoice api={cfg.uploadApi} canWrite={canWrite} busy={busy === 'api'} onChange={setApi} />}

          <EnhancedNote google={google} />

          <p className="text-xs text-foreground-muted">
            {t('googleAds.conversions.queueRules')}{' '}
            {dataManager ? t('googleAds.conversions.refundsDataManager') : t('googleAds.conversions.refundsAdsApi')}
          </p>

          {cfg.lastRun && (
            <p className="text-xs">
              {t.rich('googleAds.conversions.lastRun', {
                muted: c => <span className="text-foreground-muted">{c}</span>,
                date: when(cfg.lastRunAt, sf),
                uploaded: cfg.lastRun.uploaded,
                retrying: cfg.lastRun.retrying,
                failed: cfg.lastRun.failed,
                skipped: cfg.lastRun.skipped,
              })}
              {cfg.lastRun.error && <span className="[overflow-wrap:anywhere] block text-red-600 dark:text-red-400 mt-1">{cfg.lastRun.error}</span>}
            </p>
          )}
        </div>
      </Section>

      <WidgetArea area="google_ads.conversions.kpis" period={range} className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label={t('googleAds.status.uploaded')} value={count(summary.counts.uploaded)} sub={t('googleAds.conversions.purchaseValue', { value: money(summary.uploadedValue, currency) })} />
        <Tile label={t('googleAds.status.pending')} value={count(summary.counts.pending)} sub={t('googleAds.conversions.waitingOverall', { n: count(summary.backlog.pending) })} />
        <Tile
          label={t('googleAds.status.failed')}
          value={count(summary.counts.failed)}
          sub={t('googleAds.conversions.failedOverall', { n: count(summary.backlog.failed) })}
          alert={summary.backlog.failed > 0}
        />
        <Tile label={t('googleAds.status.skipped')} value={count(summary.counts.skipped)} sub={t('googleAds.conversions.skippedSub')} />
      </WidgetArea>

      <Section title={t('googleAds.sections.conversionActions')}>
        {googleError ? (
          <p className="[overflow-wrap:anywhere] text-sm text-red-500">{googleError}</p>
        ) : !google ? (
          <LoadingTable bare columns={conversionActionColumns(t)} rows={3} />
        ) : (
          <ActionsTable
            actions={google.actions}
            current={active ? cfg.action : null}
            canWrite={canWrite}
            busy={busy}
            onUse={choose}
            uploadable={uploadActions.length}
          />
        )}
        {google?.errors.length ? (
          <ul className="[overflow-wrap:anywhere] mt-3 text-xs text-red-600 dark:text-red-400 space-y-1">
            {google.errors.map(e => (
              <li key={e.step}>
                <b>{e.step}</b>: {e.message}
              </li>
            ))}
          </ul>
        ) : null}
      </Section>

      {(dataManager || !!requests?.length) && (
        <Section title={t('googleAds.conversions.processingTitle')}>
          <RequestsTable requests={requests} error={requestsError} />
        </Section>
      )}

      <Section title={t('googleAds.sections.importSummary')}>
        <Diagnostics items={google?.diagnostics ?? null} actionName={active ? cfg.actionName : null} />
      </Section>

      <UploadLogSection
        canWrite={canWrite}
        currency={currency}
        reloadKey={logKey}
        failedOverall={summary.backlog.failed}
        busy={busy}
        onRetry={retry}
      />
    </div>
  )
}

function Tile({ label, value, sub, alert }: { label: string; value: string; sub?: string; alert?: boolean }) {
  const { look, attrs, valueStyle, note, icon } = useOwnCard()
  if (look?.hideSub) sub = undefined
  // phone-controls: keep (a KPI card, taller than 44, that links when it has an href)
  const cls = `kpi-card min-w-0 flex flex-col gap-0.5 bg-surface-elevated border rounded-xl px-3 py-2.5 sm:px-4 ${alert ? 'border-red-500/40' : 'border-border-default'}`
  const body = (
    <>
      <LabelRow icon={icon}>
        <p className="text-xs text-foreground-muted uppercase tracking-wide font-medium leading-tight break-words">
          {label}
          {note}
        </p>
      </LabelRow>
      <p className={`${sizeOf(look, ['text-base', 'text-lg', 'text-2xl'])} font-bold ${sizeOf(look, ['leading-6', 'leading-7', 'leading-8'])} tabular-nums text-foreground [overflow-wrap:anywhere]`} style={valueStyle}>{value}</p>
      {sub && <p className="text-xs leading-4 text-foreground-muted">{sub}</p>}
      {look?.after}
    </>
  )
  return look?.href ? (
    <Link {...attrs} href={look.href} className={`${cls} hover:border-accent-400 transition-colors`}>
      {body}
    </Link>
  ) : (
    <div {...attrs} className={cls}>
      {body}
    </div>
  )
}

function AccessNote({ auth, canWrite }: { auth: ConversionAuth; canWrite: boolean }) {
  const t = useTranslations('admin.marketing')
  if (auth.dataManager === 'unknown' && auth.connectedVia === 'manual') {
    return (
      <p className="text-xs text-foreground-secondary break-words">
        {t('googleAds.conversions.access.manualToken', { scope: 'https://www.googleapis.com/auth/datamanager' })}
      </p>
    )
  }
  if (auth.dataManager !== 'missing') return null
  const own = auth.connectedVia === 'oauth' || auth.connectedVia === 'manual'
  return (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 space-y-2">
      <p className="font-medium text-foreground flex items-center gap-1.5">
        <KeyRound className="w-4 h-4 text-amber-600" />
        {own ? t('googleAds.conversions.access.reconnectTitle') : t('googleAds.conversions.access.notAllowedTitle')}
      </p>
      <p className="text-xs text-foreground-secondary">
        {own ? t('googleAds.conversions.access.ownBody') : auth.connectedVia === 'manager' ? t('googleAds.conversions.access.managerBody') : t('googleAds.conversions.access.platformBody')}
      </p>
      {own &&
        (canWrite ? (
          <a
            href={RECONNECT_URL}
            className="control-sm bg-accent-500 font-medium text-white hover:bg-accent-600"
          >
            {t('googleAds.conversions.access.reconnect')}
          </a>
        ) : (
          <p className="text-xs text-foreground-muted">{t('googleAds.conversions.access.adminCanReconnect')}</p>
        ))}
    </div>
  )
}

function ApiChoice({
  api,
  canWrite,
  busy,
  onChange,
}: {
  api: UploadApi
  canWrite: boolean
  busy: boolean
  onChange: (api: UploadApi) => void
}) {
  const t = useTranslations('admin.marketing')
  const label = (a: UploadApi) => (a === 'data_manager' ? t('googleAds.conversions.dataManagerApi') : 'Google Ads API')
  return (
    <div className="space-y-1">
      {canWrite ? (
        <div className="flex flex-wrap items-center gap-3 text-xs" role="radiogroup" aria-label={t('googleAds.conversions.uploadThrough')}>
          <span className="text-foreground-muted">{t('googleAds.conversions.uploadThrough')}</span>
          {(['data_manager', 'ads_api'] as const).map(a => (
            <label key={a} className="flex items-center gap-1.5">
              <input type="radio" name="upload-api" checked={api === a} disabled={busy} onChange={() => onChange(a)} />
              {label(a)}
            </label>
          ))}
        </div>
      ) : (
        <p className="text-xs text-foreground-muted">{t('googleAds.conversions.uploadsThrough', { api: label(api) })}</p>
      )}
      {api === 'ads_api' && (
        <p className="text-xs text-amber-700 dark:text-amber-400 break-words">
          {t('googleAds.conversions.adsApiWarning', { code: 'CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE' })}
        </p>
      )}
    </div>
  )
}

function RequestsTable({ requests, error }: { requests: DataManagerRequest[] | null; error: string | null }) {
  const t = useTranslations('admin.marketing')
  const sf = useStoreFormatters()
  const head = {
    sent: t('googleAds.conversions.cols.sent'),
    kind: t('googleAds.columns.kind'),
    events: t('googleAds.conversions.cols.events'),
    google: 'Google',
    detail: t('googleAds.columns.detail'),
    id: t('googleAds.conversions.cols.requestId'),
  }
  if (error) return <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>
  if (!requests) return <LoadingTable bare columns={Object.values(head)} numeric={[head.events]} rows={3} />
  return (
    <div className="space-y-2">
      <p className="text-xs text-foreground-muted">{t('googleAds.conversions.requestsIntro')}</p>
      <Table<DataManagerRequest>
        rows={requests}
        rowKey={r => r.requestId}
        empty={t('googleAds.conversions.noRequests')}
        cols={[
          { key: 'sent', label: head.sent, render: r => when(r.createdAt, sf), sort: r => new Date(r.createdAt).getTime(), sortType: 'date' },
          { key: 'kind', label: head.kind, render: r => (r.kind === 'purchase' ? t('googleAds.conversions.purchases') : t('googleAds.conversions.adjustments')), sort: r => r.kind },
          { key: 'events', label: head.events, num: true, render: r => count(r.events), sort: r => r.events },
          {
            key: 'status',
            label: head.google,
            sort: r => r.status,
            render: r => {
              const known = REQUEST_LABEL[r.status]
              return <Badge tone={known?.tone ?? 'muted'}>{known ? t(`googleAds.conversions.request.${known.key}`) : humanize(r.status)}</Badge>
            },
          },
          {
            key: 'detail',
            wrap: true,
            label: head.detail,
            sort: r => r.errors.length + r.warnings.length + r.fieldWarnings.length,
            render: r => (
              <span className="text-xs">
                {r.errors.length > 0 && <span className="block text-red-600 dark:text-red-400">{t('googleAds.conversions.rejectedReasons', { reasons: reasons(r.errors) })}</span>}
                {r.warnings.length > 0 && <span className="block text-foreground-muted">{t('googleAds.conversions.warningReasons', { reasons: reasons(r.warnings) })}</span>}
                {r.fieldWarnings.length > 0 && (
                  <span className="block text-foreground-muted">
                    {t('googleAds.conversions.fieldsIgnored', { fields: r.fieldWarnings.map(w => w.description || reasonLabel(w.reason)).join('; ') })}
                  </span>
                )}
                {r.error && <span className="block text-foreground-muted">{t('googleAds.conversions.statusCheck', { error: r.error })}</span>}
                {!r.errors.length && !r.warnings.length && !r.fieldWarnings.length && !r.error && (
                  <span className="text-foreground-muted">{r.status === 'PROCESSING' ? t('googleAds.conversions.checkedTimes', { n: r.checks }) : '-'}</span>
                )}
              </span>
            ),
          },
          { key: 'id', label: head.id, sort: r => r.requestId, render: r => <span className="font-mono text-[11px] text-foreground-muted">{r.requestId}</span> },
        ]}
      />
    </div>
  )
}

/** Google's verdict on the request that sent an uploaded row. */
function googleVerdict(r: UploadRow, t: T, sf: Formatters): string | null {
  if (r.status !== 'uploaded' || !r.request_status) return null
  if (r.request_status === 'SUCCESS') return t('googleAds.conversions.verdict.confirmed')
  if (r.request_status === 'PROCESSING') return t('googleAds.conversions.verdict.processing', { date: when(r.uploaded_at, sf) })
  if (r.request_status === 'PARTIAL_SUCCESS') {
    const rejected = (r.request_errors ?? []).reduce((n, c) => n + c.count, 0)
    return t('googleAds.conversions.verdict.partial', { rejected, total: r.request_events ?? '?', reasons: reasons(r.request_errors ?? []) })
  }
  return t('googleAds.conversions.verdict.noStatus', { date: when(r.uploaded_at, sf) })
}

function EnhancedNote({ google }: { google: GoogleConversionsData | null }) {
  const t = useTranslations('admin.marketing')
  const s = google?.settings
  if (!s) return null
  const on = s.acceptedCustomerDataTerms === true && s.enhancedConversions === 'ON'
  return (
    <p className="text-xs text-foreground-secondary">
      {on ? t('googleAds.conversions.enhancedOn') : t('googleAds.conversions.enhancedOff')}
      {s.conversionCustomer && s.trackingStatus === 'CONVERSION_TRACKING_MANAGED_BY_ANOTHER_MANAGER' && (
        <> {t('googleAds.conversions.managedIn', { account: formatCid(s.conversionCustomer) })}</>
      )}
    </p>
  )
}

function ActionsTable({
  actions,
  current,
  canWrite,
  busy,
  onUse,
  uploadable,
}: {
  actions: GoogleConversionAction[]
  current: string | null
  canWrite: boolean
  busy: string | null
  onUse: (a: GoogleConversionAction) => void
  uploadable: number
}) {
  const t = useTranslations('admin.marketing')
  const primaryPurchases = actions.filter(a => a.category === 'PURCHASE' && a.primaryForGoal && a.status === 'ENABLED')
  return (
    <div className="space-y-3">
      {primaryPurchases.length > 1 && (
        <p className="text-xs text-red-600 dark:text-red-400">
          {t('googleAds.conversions.manyPrimary', { n: primaryPurchases.length, names: primaryPurchases.map(a => a.name).join(', ') })}
        </p>
      )}
      {!uploadable && (
        <p className="text-xs text-foreground-muted">{t('googleAds.conversions.noImportAction')}</p>
      )}
      <Table
        rows={actions}
        rowKey={a => a.resourceName}
        empty={t('googleAds.conversions.noActions')}
        cols={[
          {
            key: 'name',
            wrap: true,
            label: t('googleAds.columns.action'),
            render: a => (
              <span>
                {a.name}
                {a.resourceName === current && (
                  <span className="ms-2">
                    <Badge tone="green">{t('googleAds.conversions.uploadingHere')}</Badge>
                  </span>
                )}
              </span>
            ),
            sort: a => a.name,
          },
          { key: 'type', label: t('googleAds.columns.type'), render: a => humanize(a.type), sort: a => a.type ?? '' },
          { key: 'category', label: t('googleAds.columns.category'), render: a => humanize(a.category), sort: a => a.category ?? '' },
          { key: 'counting', label: t('googleAds.columns.counting'), render: a => humanize(a.countingType), sort: a => a.countingType ?? '' },
          {
            key: 'primary',
            label: t('googleAds.columns.goal'),
            sort: a => (a.primaryForGoal == null ? 2 : a.primaryForGoal ? 0 : 1),
            render: a => (a.primaryForGoal == null ? '-' : a.primaryForGoal ? <Badge tone="green">{t('googleAds.conversions.primary')}</Badge> : <Badge>{t('googleAds.conversions.secondary')}</Badge>),
          },
          { key: 'status', label: t('googleAds.columns.status'), sort: a => a.status ?? '', render: a => <Badge tone={a.status === 'ENABLED' ? 'green' : 'muted'}>{humanize(a.status)}</Badge> },
          {
            key: 'use',
            label: '',
            render: a =>
              canWrite && a.type === 'UPLOAD_CLICKS' && a.status === 'ENABLED' && a.resourceName !== current ? (
                <button
                  type="button"
                  onClick={() => onUse(a)}
                  disabled={busy === `use-${a.id}`}
                  className="text-xs text-accent-600 hover:underline disabled:opacity-60"
                >
                  {t('googleAds.conversions.uploadHere')}
                </button>
              ) : null,
          },
        ]}
      />
    </div>
  )
}

function Diagnostics({ items, actionName }: { items: OfflineDiagnostics[] | null; actionName: string | null }) {
  const t = useTranslations('admin.marketing')
  if (!items) return <LoadingLines lines={3} />
  const shown = items.filter(i => i.scope === 'account' || !actionName || i.actionName === actionName)
  if (!shown.length) return <Empty msg={t('googleAds.conversions.noDiagnostics')} />
  return (
    <div className="space-y-4">
      {shown.map((i, idx) => (
        <div key={`${i.scope}-${i.actionName ?? ''}-${i.client ?? ''}-${idx}`} className="space-y-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <b>{i.scope === 'account' ? t('googleAds.reports.account') : i.actionName}</b>
            <span className="text-xs text-foreground-muted">{humanize(i.client)}</span>
            <Badge tone={i.status === 'EXCELLENT' || i.status === 'GOOD' ? 'green' : i.status === 'NEEDS_ATTENTION' ? 'red' : 'muted'}>
              {humanize(i.status)}
            </Badge>
          </div>
          <p className="text-xs text-foreground-secondary">
            {t('googleAds.conversions.diagSummary', {
              ok: count(i.successful),
              total: count(i.total),
              rate: pct(i.successRate, 1),
              pending: count(i.pending),
              last: i.lastUpload || '-',
            })}
          </p>
          {i.alerts.length > 0 && (
            <ul className="[overflow-wrap:anywhere] text-xs text-red-600 dark:text-red-400 space-y-0.5">
              {i.alerts.map(a => (
                <li key={a.error}>
                  {a.percent != null ? t('googleAds.conversions.alertShare', { error: humanize(a.error), percent: pct(a.percent, 1) }) : humanize(a.error)}
                </li>
              ))}
            </ul>
          )}
          {i.daily.length > 0 && (
            <div className="flex flex-wrap gap-2 text-[11px] text-foreground-muted">
              {i.daily.map(s => (
                <span key={s.key} className="rounded border border-border-default px-1.5 py-0.5">
                  {t('googleAds.conversions.dailyLine', { day: s.key, ok: s.successful, failed: s.failed, pending: s.pending })}
                </span>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

// i18n-keys: admin.marketing.googleAds.conversions.kinds.*
const KINDS = ['purchase', 'retraction', 'restatement']

function UploadLogSection({
  canWrite,
  currency,
  reloadKey,
  failedOverall,
  busy,
  onRetry,
}: {
  canWrite: boolean
  currency: string
  reloadKey: number
  failedOverall: number
  busy: string | null
  onRetry: (ids?: number[]) => void
}) {
  const t = useTranslations('admin.marketing')
  const sf = useStoreFormatters()
  const [status, setStatus] = useState<UploadStatus | ''>('')
  const logSort = useListSort('uploads')
  const list = usePagedList<UploadRow>({
    key: `${status}|${reloadKey}|${logSort.sort ?? ''}|${logSort.dir}`,
    fetchPage: async (page, signal) => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '10' })
      if (status) qs.set('status', status)
      if (logSort.sort) {
        qs.set('sort', logSort.sort)
        qs.set('dir', logSort.dir)
      }
      const j = await fetchJson<UploadLog>(`/api/admin/google-ads/conversions?${qs}`, signal)
      return { rows: j.rows, total: j.total }
    },
  })

  return (
    <Section
      title={t('googleAds.sections.uploadLog')}
      action={
        canWrite && failedOverall > 0 ? (
          <IconButton icon={RotateCcw} label={t('googleAds.conversions.retryAll')} size="sm" busy={busy === 'retry'} onClick={() => onRetry()} />
        ) : undefined
      }
    >
      <div className="flex flex-wrap gap-1 mb-3">
        {(['', ...UPLOAD_STATUSES] as const).map(s => (
          <button
            key={s || 'all'}
            type="button"
            onClick={() => setStatus(s)}
            className={`control-xs border ${
              status === s ? 'border-accent-500 text-foreground font-medium' : 'border-border-default text-foreground-muted hover:text-foreground'
            }`}
          >
            {s ? statusText(t, s) : t('googleAds.conversions.all')}
          </button>
        ))}
      </div>
      {list.error ? (
        <p className="[overflow-wrap:anywhere] text-sm text-red-500">{list.error}</p>
      ) : list.loading ? (
        <LoadingTable bare columns={uploadLogColumns(t)} numeric={[t('googleAds.columns.value')]} rows={5} />
      ) : (
        <>
          <DataTable<UploadRow>
            bare
            autoCards
            sortNs="uploads"
            rows={list.rows}
            pager={list.pager}
            noun={t('googleAds.conversions.noun')}
            rowKey={r => String(r.id)}
            empty={t('googleAds.conversions.noQueue')}
            cols={[
              { key: 'created', label: t('googleAds.columns.queued'), sortParam: 'created', sortType: 'date', render: r => when(r.created_at, sf) },
              { key: 'order', label: t('googleAds.columns.order'), sortParam: 'order', render: r => r.order_number },
              {
                key: 'kind',
                label: t('googleAds.columns.kind'),
                sortParam: 'kind',
                render: r => `${KINDS.includes(r.kind) ? t(`googleAds.conversions.kinds.${r.kind}`) : r.kind}${r.kind === 'restatement' ? ` #${r.version}` : ''}`,
              },
              { key: 'value', label: t('googleAds.columns.value'), num: true, sortParam: 'value', render: r => (r.kind === 'retraction' ? '-' : money(r.value, r.currency_code || currency, 2)) },
              { key: 'click', label: t('googleAds.columns.click'), sortParam: 'click', render: r => r.click ?? '-' },
              {
                key: 'consent',
                label: t('googleAds.columns.adsConsent'),
                sortParam: 'consent',
                render: r => (r.ads_consent == null ? '-' : r.ads_consent ? t('googleAds.conversions.yes') : t('googleAds.conversions.no')),
              },
              {
                key: 'status',
                label: t('googleAds.columns.status'),
                sortParam: 'status',
                render: r => (
                  <span className="whitespace-nowrap">
                    <Badge tone={STATUS_TONE[r.status]}>{statusText(t, r.status)}</Badge>
                    {r.attempts > 0 && <span className="ms-1 text-[11px] text-foreground-muted">x{r.attempts}</span>}
                  </span>
                ),
              },
              {
                key: 'detail',
                label: t('googleAds.columns.detail'),
                sortParam: 'detail',
                render: r => (
                  <span className={`block max-w-[24rem] whitespace-normal md:min-w-[12rem] text-xs [overflow-wrap:anywhere] ${r.status === 'failed' ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`}>
                    {r.error ||
                      googleVerdict(r, t, sf) ||
                      (r.status === 'uploaded'
                        ? t('googleAds.conversions.uploadedAt', { date: when(r.uploaded_at, sf) })
                        : r.status === 'pending'
                          ? t('googleAds.conversions.nextTry', { date: when(r.next_attempt_at, sf) })
                          : '-')}
                  </span>
                ),
              },
              {
                key: 'retry',
                label: '',
                render: r =>
                  canWrite && r.status === 'failed' ? (
                    <IconButton icon={RefreshCw} label={t('googleAds.conversions.retry')} size="sm" busy={busy === `retry-${r.id}`} onClick={() => onRetry([r.id])} />
                  ) : null,
              },
            ]}
          />
        </>
      )}
    </Section>
  )
}
