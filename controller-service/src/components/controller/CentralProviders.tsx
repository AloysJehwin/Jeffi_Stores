'use client'

import { useCallback, useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { Check, CircleAlert, Copy, KeyRound, Loader2, Zap } from 'lucide-react'
import { api, btnGhost } from '@/components/admin/kit/core'
import { Panel } from '@/components/admin/providers/parts'
import { CENTRAL_ENV, CENTRAL_URL, type CentralProvidersPayload, type CentralStatus } from '@controller/lib/providers/central-model'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { LookIcon, LookNote, useOwnCard, valueSize, valueStyle } from './own-card'

// The platform's own Razorpay, Delhivery and Shiprocket accounts. Jeffi Stores collects and ships on them; stores without their own
// account use them too. Their keys live in the platform secrets: the page shows their state, what runs on them and
// masked hints, and tests them.

type Provider = 'razorpay' | 'delhivery' | 'shiprocket'
type Result = { ok: boolean; message: string; at: string }
type Health = { label: string; dot: string; text: string }
type Translate = (key: string, values?: Record<string, string | number>) => string

const lastWebhook = (t: Translate, iso: string | null | undefined): string => {
  const m = iso ? Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000)) : NaN
  if (Number.isNaN(m)) return t('providers.central.webhook.none')
  if (m < 2) return t('providers.central.webhook.justNow')
  if (m < 60) return t('providers.central.webhook.minutes', { count: m })
  const h = Math.round(m / 60)
  if (h < 24) return t('providers.central.webhook.hours', { count: h })
  const d = Math.round(h / 24)
  return d === 1 ? t('providers.central.webhook.yesterday') : t('providers.central.webhook.days', { count: d })
}

const GREEN: Omit<Health, 'label'> = { dot: 'bg-green-500', text: 'text-green-700 dark:text-green-400' }
const AMBER: Omit<Health, 'label'> = { dot: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-400' }
const RED: Omit<Health, 'label'> = { dot: 'bg-red-500', text: 'text-red-600 dark:text-red-400' }

function health(t: Translate, s: CentralStatus): Health {
  if (!s.configured) return { label: t('providers.central.health.notSet'), ...RED }
  if (s.mode === 'test') return { label: t('providers.central.health.testMode'), ...AMBER }
  return { label: t('providers.central.health.live'), ...GREEN }
}

const n = (v: number | undefined) => (v ?? 0).toLocaleString('en-IN')
const counted = (v: number | undefined) => ({ count: v ?? 0, formatted: n(v) })

function usedBy(t: Translate, provider: Provider, s: CentralStatus): string {
  return provider === 'razorpay'
    ? t('providers.central.usedByRoute', counted(s.usage.storesOnRoute))
    : t('providers.central.usedByPlatform', counted(s.usage.storesOnPlatform))
}

function Tile({ label, s, provider }: { label: string; s: CentralStatus; provider: Provider }) {
  const t = useTranslations('controller.console')
  const { look, attrs } = useOwnCard()
  const h = health(t, s)
  return (
    <a {...attrs} href={`#central-${provider}`} className="block min-w-0 rounded-xl border border-border-default bg-surface-elevated px-4 py-3 transition-colors hover:border-accent-400">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-xs font-medium uppercase tracking-wide text-foreground-muted">
          <LookIcon look={look} />
          {label}
          <LookNote look={look} />
        </p>
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium ${h.text}`}>
          <span aria-hidden className={`h-2 w-2 rounded-full ${h.dot}`} />
          {h.label}
        </span>
      </div>
      <p className={`mt-1.5 truncate font-mono ${valueSize(look, 'text-sm', 'text-xs', 'text-base')} text-foreground`} style={valueStyle(look)} title={s.hint ?? undefined}>{s.hint ?? t('providers.central.noKey')}</p>
      {!look?.hideSub && <p className="mt-0.5 text-xs text-foreground-muted">{s.configured ? usedBy(t, provider, s) : t('providers.central.usedByNothing')}</p>}
      {look?.after}
    </a>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-start sm:gap-4">
      <dt className="shrink-0 text-xs text-foreground-muted sm:w-36">{label}</dt>
      <dd className="min-w-0 break-words text-sm text-foreground">{children}</dd>
    </div>
  )
}

function Check_({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 ${ok ? 'text-green-700 dark:text-green-400' : 'text-amber-700 dark:text-amber-400'}`}>
      {ok ? <Check className="h-3.5 w-3.5" /> : <CircleAlert className="h-3.5 w-3.5" />}
      {children}
    </span>
  )
}

function CopyUrl({ url }: { url: string }) {
  const t = useTranslations('controller.console')
  const [copied, setCopied] = useState(false)
  return (
    <span className="flex min-w-0 items-center gap-2">
      <code dir="ltr" className="min-w-0 truncate font-mono text-xs" title={url}>{url}</code>
      <button
        type="button"
        aria-label={t('providers.central.copyWebhookUrl')}
        className="inline-flex h-control shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border-default px-2 text-xs text-foreground hover:bg-surface-secondary"
        onClick={() => {
          void navigator.clipboard?.writeText(url).then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          })
        }}
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        {copied ? t('providers.central.copied') : t('providers.central.copy')}
      </button>
    </span>
  )
}

function Card({
  provider,
  title,
  description,
  breaks,
  status,
  canWrite,
  runs,
}: {
  provider: Provider
  title: string
  description: string
  /** One line on what stops working while the account is not set. */
  breaks: string
  status: CentralStatus
  canWrite: boolean
  runs: { label: string; value?: string }[]
}) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const h = health(t, status)
  const env = CENTRAL_ENV[provider].join(', ')

  const test = async () => {
    setBusy(true)
    setResult(null)
    const { ok, data } = await api(CENTRAL_URL, { method: 'POST', json: { provider } })
    setBusy(false)
    setResult({ ok: ok && data.ok !== false, message: data.message || data.error || (ok ? t('providers.central.done') : t('providers.central.failed')), at: new Date().toISOString() })
  }

  return (
    <Panel
      id={`central-${provider}`}
      title={title}
      description={description}
      actions={
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium ${h.text}`}>
          <span aria-hidden className={`h-2 w-2 rounded-full ${h.dot}`} />
          {h.label}
        </span>
      }
    >
      <div className="space-y-4">
        {!status.configured && (
          <div className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/5 px-4 py-3">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0 text-sm">
              <p className="font-medium text-foreground">{t('providers.central.notSetTitle', { name: title })}</p>
              <p className="mt-0.5 text-xs text-foreground-muted">{breaks}</p>
              <p className="mt-1 text-xs text-foreground-muted [overflow-wrap:anywhere]">
                {t.rich('providers.central.addSecret', { env, code: chunks => <code dir="ltr" className="font-mono">{chunks}</code> })}
              </p>
            </div>
          </div>
        )}

        {status.configured && (
          <>
            <section aria-label={t('providers.central.accountLabel', { name: title })}>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('providers.central.account')}</h4>
              <dl className="mt-1 divide-y divide-border-default">
                <Row label={t('providers.central.platformSecrets')}>
                  <code dir="ltr" className="font-mono text-xs [overflow-wrap:anywhere]">{env}</code>
                </Row>
                {status.hint && (
                  <Row label={provider === 'razorpay' ? t('providers.central.keyId') : t('providers.central.apiToken')}>
                    <span className="font-mono text-xs">{status.hint}</span>
                  </Row>
                )}
                {provider === 'razorpay' && (
                  <>
                    <Row label={t('providers.central.mode')}>
                      {status.mode === 'live' ? t('providers.central.modes.live') : status.mode === 'test' ? t('providers.central.modes.test') : status.mode ?? '-'}
                    </Row>
                    <Row label={t('providers.central.secrets')}>
                      <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                        <Check_ ok={!!status.secretSet}>{status.secretSet ? t('providers.central.keySecretSet') : t('providers.central.keySecretNotSet')}</Check_>
                        <Check_ ok={!!status.webhookSecretSet}>{status.webhookSecretSet ? t('providers.central.webhookSecretSet') : t('providers.central.webhookSecretNotSet')}</Check_>
                      </span>
                    </Row>
                    {status.webhookUrl && (
                      <Row label={t('providers.central.webhookUrl')}>
                        <CopyUrl url={status.webhookUrl} />
                      </Row>
                    )}
                    <Row label={t('providers.central.lastWebhook')}>
                      <span className={status.lastWebhookAt ? '' : 'text-foreground-muted'}>
                        {lastWebhook(t, status.lastWebhookAt)}
                      </span>
                    </Row>
                  </>
                )}
              </dl>
            </section>

            <section aria-label={t('providers.central.runsOnLabel', { name: title })}>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('providers.central.runsOn')}</h4>
              <ul className="mt-1 divide-y divide-border-default text-sm">
                {runs.map(r => (
                  <li key={r.label} className="flex items-center justify-between gap-3 py-1.5">
                    <span className="min-w-0 text-foreground">{r.label}</span>
                    {r.value && <span className="shrink-0 whitespace-nowrap tabular-nums text-xs text-foreground-muted">{r.value}</span>}
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}

        {canWrite && status.configured && (
          <button type="button" className={`${btnGhost} whitespace-nowrap`} disabled={busy} onClick={test}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
            {busy ? t('providers.central.testing') : t('providers.central.testConnection')}
          </button>
        )}

        {result && (
          <p
            role="status"
            className={`flex items-start gap-1.5 rounded-lg border px-3 py-2 text-xs ${result.ok ? 'border-green-500/40 bg-green-500/5 text-green-700 dark:text-green-400' : 'border-red-500/40 bg-red-500/5 text-red-600 dark:text-red-400'}`}
          >
            {result.ok ? <Check className="mt-px h-3.5 w-3.5 shrink-0" /> : <CircleAlert className="mt-px h-3.5 w-3.5 shrink-0" />}
            <span className="min-w-0 break-words">
              {result.message} <span className="whitespace-nowrap text-foreground-muted">{f.date(result.at, { dateStyle: 'medium', timeStyle: 'short' })}</span>
            </span>
          </p>
        )}
      </div>
    </Panel>
  )
}

export default function CentralProviders({ canWrite }: { canWrite: boolean }) {
  const t = useTranslations('controller.console')
  const [data, setData] = useState<CentralProvidersPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    const { ok, data: d } = await api<CentralProvidersPayload>(CENTRAL_URL)
    if (ok) setData(d)
    else setError(d.error || t('providers.central.loadError'))
  }, [t])
  useEffect(() => {
    load()
  }, [load])

  if (error) return <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
  if (!data)
    return (
      <p role="status" className="text-sm text-foreground-muted">
        {t('providers.central.loading')}
      </p>
    )

  const rz = data.razorpay
  const dl = data.delhivery
  const sr = data.shiprocket
  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="console.providers.central.status" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Tile key="razorpay" label="Razorpay" s={rz} provider="razorpay" />
        <Tile key="delhivery" label="Delhivery" s={dl} provider="delhivery" />
        {sr && <Tile key="shiprocket" label="Shiprocket" s={sr} provider="shiprocket" />}
      </WidgetArea>
      <div className="grid grid-cols-1 items-start gap-5 max-md:gap-4 xl:grid-cols-2">
        <Card
          provider="razorpay"
          title="Razorpay"
          description={t('providers.central.razorpay.description')}
          breaks={t('providers.central.razorpay.breaks')}
          status={rz}
          canWrite={canWrite}
          runs={[
            { label: t('providers.central.razorpay.collections') },
            { label: t('providers.central.razorpay.topUps') },
            { label: t('providers.central.razorpay.subscriptions') },
            { label: t('providers.central.razorpay.payouts'), value: t('providers.central.stores', counted(rz.usage.storesOnRoute)) },
            { label: t('providers.central.razorpay.ownStores'), value: n(rz.usage.storesOwn) },
          ]}
        />
        <Card
          provider="delhivery"
          title="Delhivery"
          description={t('providers.central.delhivery.description')}
          breaks={t('providers.central.delhivery.breaks')}
          status={dl}
          canWrite={canWrite}
          runs={[
            { label: t('providers.central.delhivery.shipments') },
            { label: t('providers.central.delhivery.platformStores'), value: n(dl.usage.storesOnPlatform) },
            { label: t('providers.central.delhivery.ownStores'), value: n(dl.usage.storesOwn) },
          ]}
        />
        {sr && (
          <Card
            provider="shiprocket"
            title="Shiprocket"
            description={t('providers.central.shiprocket.description')}
            breaks={t('providers.central.shiprocket.breaks')}
            status={sr}
            canWrite={canWrite}
            runs={[
              { label: t('providers.central.shiprocket.platformStores'), value: n(sr.usage.storesOnPlatform) },
              { label: t('providers.central.shiprocket.ownStores'), value: n(sr.usage.storesOwn) },
            ]}
          />
        )}
      </div>
    </div>
  )
}
