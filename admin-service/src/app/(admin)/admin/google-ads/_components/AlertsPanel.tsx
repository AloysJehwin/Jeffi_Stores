'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit/toast'
import { BellRing, Mail, RefreshCw, Settings2, X } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { AlertConfig, AlertRow, NotifySettings } from '@/lib/google-ads/alerts'
import { inputCls, btnGhost, btnPrimary } from '@/components/admin/google-ads/fields'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { DATE_TIME } from './skeletons'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useOwnCard } from '@/components/admin/kit/own-card'

// Overview > Alerts: what the rules after each sync found, with the per-store thresholds.

const RULE_KEY: Record<keyof AlertConfig, string> = {
  budget_pacing: 'budgetPacing',
  spend_spike: 'spendSpike',
  cpa_roas_target: 'cpaRoasTarget',
  zero_conversions: 'zeroConversions',
  tracking_stopped: 'trackingStopped',
  disapproved_ads: 'disapprovedAds',
  merchant_disapproved: 'merchantDisapproved',
  out_of_stock_ads: 'outOfStockAds',
  account_problems: 'accountProblems',
}

// i18n-keys: admin.marketing.googleAds.alerts.params.*

const SEV = {
  critical: 'border-red-500/40 bg-red-500/5',
  warning: 'border-amber-500/40 bg-amber-500/5',
  info: 'border-border-default bg-surface',
}

interface Payload {
  alerts: AlertRow[]
  config: AlertConfig
  notify: NotifySettings
}

export default function AlertsPanel() {
  const t = useTranslations('admin.marketing')
  const sf = useStoreFormatters()
  const canWrite = useCanWrite('google_ads')
  const [d, setD] = useState<Payload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const toast = useActionToast()
  const { attrs, note } = useOwnCard()

  const load = useCallback(async (quiet = false) => {
    const r = await fetch('/api/admin/google-ads/alerts', { credentials: 'include' }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : {}
    if (r?.ok && Array.isArray(j.alerts)) setD(j)
    else if (!quiet) setError(j.error || t('googleAds.alerts.loadFailed'))
  }, [t])
  useEffect(() => {
    load()
  }, [load])
  useLiveRefresh(() => void load(true))

  async function send(method: 'POST' | 'PUT', body: unknown, key: string, url = '/api/admin/google-ads/alerts') {
    setBusy(key)
    try {
      const r = await fetch(url, { method, credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) toast.error(j.error || t('googleAds.manage.requestFailed'))
      else if (url.endsWith('/alerts') && Array.isArray(j.alerts)) setD(j)
      return { ok: r.ok, data: j }
    } finally {
      setBusy(null)
    }
  }

  const open = d?.alerts.filter(a => a.status === 'open') ?? []
  const dismissed = d?.alerts.filter(a => a.status === 'dismissed').length ?? 0

  return (
    <div {...attrs} className="min-w-0 bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between mb-3 gap-3">
        <h2 className="min-w-0 text-sm font-semibold text-foreground uppercase tracking-wide flex items-center gap-2">
          <BellRing className="w-4 h-4" /> {t('googleAds.sections.alerts')} {open.length > 0 && <span className="text-accent-500">({open.length})</span>}
          {note}
        </h2>
        {canWrite && (
          <div className="flex items-center gap-1">
            <IconButton icon={RefreshCw} label={t('googleAds.alerts.checkNow')} busy={busy === 'eval'} onClick={() => send('POST', { op: 'evaluate' }, 'eval')} />
            <IconButton
              icon={Mail}
              label={t('googleAds.alerts.digestNow')}
              busy={busy === 'digest'}
              onClick={async () => {
                const r = await send('POST', { to: 'me' }, 'digest', '/api/admin/google-ads/digest')
                if (r.ok) toast.success(t('googleAds.alerts.digestSent', { count: r.data.sent }))
              }}
            />
            <IconButton icon={Settings2} label={t('googleAds.alerts.settings')} onClick={() => setEditing(e => !e)} />
          </div>
        )}
      </div>
      {error ? (
        <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>
      ) : !d ? (
        <LoadingLines lines={2} />
      ) : open.length === 0 ? (
        <p className="text-sm text-foreground-muted">
          {dismissed ? t('googleAds.alerts.noneOpenDismissed', { count: dismissed }) : t('googleAds.alerts.noneOpen')}
        </p>
      ) : (
        <ul className="space-y-2">
          {open.map(a => (
            <li key={a.id} className={`rounded-lg border px-3 py-2 text-sm flex items-start gap-2 ${SEV[a.severity] ?? SEV.info}`}>
              <div className="flex-1 min-w-0 break-words">
                <p className="font-medium">{a.title}</p>
                {a.message && <p className="[overflow-wrap:anywhere] text-xs text-foreground-muted">{a.message}</p>}
                <p className="text-[11px] text-foreground-muted mt-0.5">{t('googleAds.alerts.since', { date: sf.date(a.first_seen_at, DATE_TIME) })}</p>
              </div>
              {canWrite && (
                <button
                  type="button"
                  aria-label={t('googleAds.alerts.dismiss')}
                  title={t('googleAds.alerts.dismiss')}
                  disabled={busy === `d:${a.id}`}
                  onClick={() => send('POST', { op: 'dismiss', id: a.id }, `d:${a.id}`)}
                  className="relative hit-44 shrink-0 text-foreground-muted hover:text-foreground"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && d && <AlertSettings d={d} busy={busy === 'save'} onSave={(config, notify) => send('PUT', { config, notify }, 'save').then(r => r.ok && setEditing(false))} />}
    </div>
  )
}

function AlertSettings({ d, busy, onSave }: { d: Payload; busy: boolean; onSave: (c: AlertConfig, n: NotifySettings) => void }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const [config, setConfig] = useState<AlertConfig>(d.config)
  const [notify, setNotify] = useState<NotifySettings>(d.notify)
  const rules = Object.keys(RULE_KEY) as (keyof AlertConfig)[]
  const set = (rule: keyof AlertConfig, key: string, value: number | boolean) =>
    setConfig(c => ({ ...c, [rule]: { ...(c[rule] as object), [key]: value } }) as AlertConfig)
  return (
    <div className="mt-4 border-t border-border-default pt-4 space-y-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {rules.map(rule => {
          const r = config[rule] as Record<string, number | boolean>
          return (
            <div key={rule} className="rounded-lg border border-border-default p-3 space-y-2">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={!!r.enabled} onChange={e => set(rule, 'enabled', e.target.checked)} />
                {t(`googleAds.alerts.rules.${RULE_KEY[rule]}`)}
              </label>
              <div className="flex flex-wrap gap-2">
                {Object.entries(r)
                  .filter(([k]) => k !== 'enabled')
                  .map(([k, v]) => (
                    <label key={k} className="text-xs text-foreground-muted flex flex-col justify-between gap-1 w-36">
                      {t.has(`googleAds.alerts.params.${k}`) ? t(`googleAds.alerts.params.${k}`) : k}
                      <input
                        type="number"
                        className={inputCls}
                        value={Number(v)}
                        disabled={!r.enabled}
                        onChange={e => set(rule, k, Number(e.target.value))}
                      />
                    </label>
                  ))}
              </div>
            </div>
          )
        })}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={notify.emails} onChange={e => setNotify(n => ({ ...n, emails: e.target.checked }))} />
        {t('googleAds.alerts.emailNew')}
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={notify.digest} onChange={e => setNotify(n => ({ ...n, digest: e.target.checked }))} />
        {t('googleAds.alerts.weeklyDigest')}
      </label>
      <div className="flex gap-2 justify-end">
        <button type="button" className={btnGhost} onClick={() => setConfig(d.config)}>
          {t('googleAds.alerts.reset')}
        </button>
        <button type="button" className={btnPrimary} disabled={busy} onClick={() => onSave(config, notify)}>
          {tc('actions.save')}
        </button>
      </div>
    </div>
  )
}
