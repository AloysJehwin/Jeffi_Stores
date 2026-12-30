'use client'

import { useCallback, useEffect, useState } from 'react'
import { BellRing, Settings2, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import IconButton from '@/components/ui/IconButton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { CHANNEL_INFO } from '@/lib/channels/types'
import type { ChannelAlertRow } from '@/lib/channels/alerts-engine'
import type { ChangeRow } from '@/lib/channels/change-log'
import type { SyncLogRow } from '@/lib/channels/sync-run'
import type { Channel } from '@/lib/channels/types'
import { Badge, Section, api, btnGhost, btnPrimary, inputCls, when } from './ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { LoadingLines, LoadingTable } from '@/components/admin/kit/skeleton'
import { changeColumns, runColumns } from './skeletons'
import { useLiveRefresh } from '@/lib/client/live-refresh'

// Alerts, Change history and Job runs tabs, the same for every channel console.

const SEV = {
  critical: 'border-red-500/40 bg-red-500/5',
  warning: 'border-amber-500/40 bg-amber-500/5',
  info: 'border-border-default bg-surface',
}

interface AlertsPayload {
  alerts: ChannelAlertRow[]
  config: Record<string, Record<string, number | boolean>> | null
  labels: Record<string, string>
  emails: boolean
}

export function ChannelAlerts({ channel, params }: { channel: Channel; params?: Record<string, string> }) {
  const t = useTranslations('admin.customers')
  const canWrite = useCanWrite(CHANNEL_INFO[channel].readScope.replace(':read', ':write'))
  const [d, setD] = useState<AlertsPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const url = `/api/admin/channels/${channel}/alerts`

  const load = useCallback(async (quiet = false) => {
    const r = await api<AlertsPayload>(url)
    if (r.ok) setD(r.data)
    else if (!quiet) setError(r.data.error || t('channels.alerts.loadFailed'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url])
  useEffect(() => {
    load()
  }, [load])
  useLiveRefresh(() => void load(true).catch(() => {}))

  const open = d?.alerts.filter(a => a.status === 'open') ?? []
  const dismissed = d?.alerts.filter(a => a.status === 'dismissed').length ?? 0

  return (
    <Section
      title={open.length ? t('channels.alerts.titleCount', { n: formatNumber(open.length) }) : t('channels.alerts.title')}
      action={canWrite && d?.config ? <IconButton icon={Settings2} label={t('channels.alerts.settings')} onClick={() => setEditing(e => !e)} /> : undefined}
    >
      {error ? (
        <p className="text-sm text-red-500 [overflow-wrap:anywhere]">{error}</p>
      ) : !d ? (
        <LoadingLines lines={3} />
      ) : open.length === 0 ? (
        <p className="text-sm text-foreground-muted flex items-center gap-2">
          <BellRing className="w-4 h-4" /> {dismissed ? t('channels.alerts.noneDismissed', { count: dismissed, n: formatNumber(dismissed) }) : t('channels.alerts.none')}
        </p>
      ) : (
        <ul className="space-y-2">
          {open.map(a => (
            <li key={a.id} className={`rounded-lg border px-3 py-2 text-sm flex items-start gap-2 ${SEV[a.severity] ?? SEV.info}`}>
              <div className="flex-1 min-w-0 break-words">
                <p className="font-medium">{a.title}</p>
                {a.message && <p className="text-xs text-foreground-muted [overflow-wrap:anywhere]">{a.message}</p>}
                <p className="text-[11px] text-foreground-muted mt-0.5">{t('channels.alerts.since', { time: when(a.first_seen_at) })}</p>
              </div>
              {canWrite && (
                <button
                  type="button"
                  aria-label={t('channels.alerts.dismiss')}
                  title={t('channels.alerts.dismiss')}
                  disabled={busy === a.id}
                  onClick={async () => {
                    setBusy(a.id)
                    await api(`${url}/${a.id}`, { method: 'DELETE' })
                    setBusy(null)
                    load()
                  }}
                  className="relative hit-44 shrink-0 text-foreground-muted hover:text-foreground"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && d?.config && (
        <AlertSettings
          d={d}
          params={params}
          busy={busy === 'save'}
          onSave={async (config, emails) => {
            setBusy('save')
            const r = await api(url, { method: 'PUT', json: { config, emails } })
            setBusy(null)
            if (r.ok) {
              setEditing(false)
              load()
            } else setError(r.data.error || t('channels.alerts.saveFailed'))
          }}
        />
      )}
    </Section>
  )
}

function AlertSettings({
  d,
  params = {},
  busy,
  onSave,
}: {
  d: AlertsPayload
  params?: Record<string, string>
  busy: boolean
  onSave: (c: AlertsPayload['config'], emails: boolean) => void
}) {
  const t = useTranslations('admin.customers')
  const [config, setConfig] = useState(d.config!)
  const [emails, setEmails] = useState(d.emails)
  const set = (rule: string, key: string, value: number | boolean) => setConfig(c => ({ ...c, [rule]: { ...c[rule], [key]: value } }))
  return (
    <div className="mt-4 border-t border-border-default pt-4 space-y-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {Object.keys(config).map(rule => {
          const r = config[rule]
          return (
            <div key={rule} className="rounded-lg border border-border-default p-3 space-y-2">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={!!r.enabled} onChange={e => set(rule, 'enabled', e.target.checked)} />
                {d.labels[rule] ?? rule}
              </label>
              <div className="flex flex-wrap gap-2">
                {Object.entries(r)
                  .filter(([k]) => k !== 'enabled')
                  .map(([k, v]) => (
                    <label key={k} className="text-xs text-foreground-muted flex flex-col justify-between gap-1 w-36">
                      {params[k] ?? k}
                      <input type="number" className={inputCls} value={Number(v)} disabled={!r.enabled} onChange={e => set(rule, k, Number(e.target.value))} />
                    </label>
                  ))}
              </div>
            </div>
          )
        })}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={emails} onChange={e => setEmails(e.target.checked)} />
        {t('channels.alerts.email')}
      </label>
      <div className="flex gap-2 justify-end">
        <button type="button" className={btnGhost} onClick={() => setConfig(d.config!)}>
          {t('channels.alerts.reset')}
        </button>
        <button type="button" className={btnPrimary} disabled={busy} onClick={() => onSave(config, emails)}>
          {t('channels.alerts.save')}
        </button>
      </div>
    </div>
  )
}

const statusTone = (s: string) => (s === 'applied' || s === 'success' ? 'green' : s === 'partial' || s === 'running' ? 'amber' : 'red')
type T = ReturnType<typeof useTranslations<'admin.customers'>>
// i18n-keys: admin.customers.channels.status.*
const statusText = (s: string, t: T) => (t.has(`channels.status.${s}`) ? t(`channels.status.${s}`) : s)

export function ChangeHistory({ channel }: { channel: Channel }) {
  const t = useTranslations('admin.customers')
  const [rows, setRows] = useState<ChangeRow[] | null>(null)
  useEffect(() => {
    api<{ changes: ChangeRow[] }>(`/api/admin/channels/${channel}/changes`).then(r => setRows(r.data.changes ?? []))
  }, [channel])
  return (
    <Section title={t('channels.history.title')}>
      {!rows ? (
        <LoadingTable bare columns={changeColumns(t)} rows={5} />
      ) : (
        <Table
          rows={rows}
          rowKey={r => r.id}
          empty={t('channels.history.empty')}
          cols={[
            { key: 'when', label: t('channels.col.when'), render: r => <span className="whitespace-nowrap">{when(r.created_at)}</span>, sort: r => r.created_at },
            { key: 'who', label: t('channels.col.by'), render: r => r.admin_email ?? '-' },
            { key: 'what', label: t('channels.col.change'), render: r => r.summary },
            {
              key: 'status',
              label: t('channels.col.result'),
              render: r => (
                <span title={r.error ?? undefined}>
                  <Badge tone={statusTone(r.status)}>{statusText(r.status, t)}</Badge>
                </span>
              ),
            },
          ]}
        />
      )}
    </Section>
  )
}

export function JobRuns({ channel, labels = {} }: { channel: Channel; labels?: Record<string, string> }) {
  const t = useTranslations('admin.customers')
  const [rows, setRows] = useState<SyncLogRow[] | null>(null)
  useEffect(() => {
    api<{ runs: SyncLogRow[] }>(`/api/admin/channels/${channel}/runs`).then(r => setRows(r.data.runs ?? []))
  }, [channel])
  return (
    <Section title={t('channels.runs.title')}>
      {!rows ? (
        <LoadingTable bare columns={runColumns(t)} rows={5} />
      ) : (
        <Table
          rows={rows}
          rowKey={r => r.id}
          empty={t('channels.runs.empty')}
          cols={[
            { key: 'when', label: t('channels.col.started'), render: r => <span className="whitespace-nowrap">{when(r.started_at)}</span>, sort: r => r.started_at },
            { key: 'kind', label: t('channels.col.job'), render: r => labels[r.kind] ?? r.kind },
            { key: 'status', label: t('channels.col.status'), render: r => <Badge tone={statusTone(r.status)}>{statusText(r.status, t)}</Badge> },
            {
              key: 'counts',
              label: t('channels.col.rows'),
              render: r =>
                Object.entries(r.counts ?? {})
                  .map(([k, v]) => `${k} ${v}`)
                  .join(', ') || '-',
            },
            {
              key: 'errors',
              label: t('channels.col.errors'),
              render: r =>
                r.errors?.length ? (
                  <span className="text-xs text-red-500">{r.errors.map(e => `${e.step}: ${e.message}`).join('; ')}</span>
                ) : (
                  '-'
                ),
            },
          ]}
        />
      )}
    </Section>
  )
}
