'use client'

import { useEffect, useState } from 'react'
import { ExternalLink, FilePlus2, Link2, RefreshCw } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'
import { Badge, Banner, Section, btnGhost, btnPrimary, inputCls, when } from '@/components/admin/kit/core'
import GoogleSheetDisconnect from './GoogleSheetDisconnect'
import SheetOwnCredentials from './SheetOwnCredentials'
import { Pager, usePagedRows } from '@/components/admin/kit/pager'
import JobDetail from './JobDetail'
import { ACTIVE, JobBadge, duration, sheetUrl, type GsheetStatus } from './shared'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

export function connectHref(sheet?: string) {
  const s = sheet?.trim()
  return `/api/admin/data-source/google/connect${s ? `?sheet=${encodeURIComponent(s)}` : ''}`
}

/** `dropped` is the message shown when the request never reaches the server. */
async function post(url: string, dropped: string, json?: unknown): Promise<{ ok: boolean; status: number; data: any }> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(json ?? {}),
    })
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) }
  } catch {
    return { ok: false, status: 0, data: { error: dropped } }
  }
}

/** Run a sheet sync; shared by the tab and the Sync action on the tab line. */
export async function runSheetSync(sheet: string | undefined, dropped: string) {
  return post('/api/admin/data-source/google/sync', dropped, sheet?.trim() ? { sheet: sheet.trim() } : {})
}

export default function SheetTab({ gsheet, reload }: { gsheet: GsheetStatus; reload: () => Promise<void> }) {
  const tz = useStoreConfig().region?.timeZone
  const t = useTranslations('admin.core')
  const india = useStoreIsIndia()
  const tc = useTranslations('common')
  const canWrite = useCanWrite('products')
  const { showToast, showConfirm } = useToast()
  const [sheetInput, setSheetInput] = useState(gsheet.spreadsheetId ?? '')
  const [busy, setBusy] = useState<'create' | 'sync' | 'reconcile' | null>(null)
  const [selected, setSelected] = useState<Set<string> | null>(null)

  useEffect(() => {
    if (gsheet.spreadsheetId) setSheetInput(prev => prev || gsheet.spreadsheetId!)
  }, [gsheet.spreadsheetId])

  const state = gsheet.state ?? (gsheet.connected ? 'connected' : 'not_connected')
  const last = gsheet.lastSync
  const syncing = !!last && ACTIVE.has(last.status)
  const pending = last?.status === 'done' ? (last.pendingDeletions ?? []) : []
  const chosen = selected ?? new Set(pending.map(p => p.productId))
  const { shown: pendingPage, pager: pendingPager } = usePagedRows(pending, 10, last?.id ?? null)
  const sheetChanged = !!sheetInput.trim() && sheetInput.trim() !== gsheet.spreadsheetId && !sheetInput.includes(gsheet.spreadsheetId ?? '\u0000')
  const took = last ? duration(last.createdAt, last.finishedAt, t) : null
  const via =
    gsheet.connectedVia === 'oauth'
      ? t('dataSource.sheet.via.oauth')
      : gsheet.connectedVia === 'own_oauth'
        ? t('dataSource.sheet.via.ownOauth')
        : gsheet.connectedVia === 'service_account'
          ? t('dataSource.sheet.via.serviceAccount')
          : gsheet.connectedVia

  const finish = async (ok: boolean, text: string) => {
    showToast(text, ok ? 'success' : 'error')
    await reload()
  }

  const createSheet = async () => {
    setBusy('create')
    const r = await post(india ? '/api/admin/data-source/google/create' : '/api/admin/data-source/google/create?abroad=1', t('dataSource.sync.dropped'))
    if (r.ok && r.data.spreadsheetId) setSheetInput(r.data.spreadsheetId)
    await finish(r.ok, r.ok ? t('dataSource.sheet.created') : r.data.error || t('dataSource.sheet.createFailed', { status: r.status }))
    setBusy(null)
  }

  const syncNow = async () => {
    setBusy('sync')
    const r = await runSheetSync(sheetChanged ? sheetInput : undefined, t('dataSource.sync.dropped'))
    const extra = r.ok && r.data.invalid ? ` ${t('dataSource.sync.skipped', { count: r.data.invalid })}` : ''
    await finish(r.ok, r.ok ? `${t(r.data.status === 'checked' ? 'dataSource.sync.checked' : 'dataSource.sync.queued', { total: r.data.totalRows })}${extra}` : r.data.error || t('dataSource.sync.failed', { status: r.status }))
    setBusy(null)
  }

  const reconcile = async (decision: 'approve' | 'keep') => {
    if (!last || chosen.size === 0) return
    if (decision === 'approve') {
      const ok = await showConfirm({
        title: t('dataSource.sheet.removeTitle', { count: chosen.size }),
        message: t('dataSource.sheet.removeMessage'),
        confirmText: tc('actions.remove'),
        cancelText: tc('actions.cancel'),
        type: 'danger',
      })
      if (!ok) return
    }
    setBusy('reconcile')
    const all = chosen.size === pending.length
    const r = await post('/api/admin/data-source/google/reconcile', t('dataSource.sync.dropped'), {
      jobId: last.id,
      decision,
      ...(all ? {} : { productIds: [...chosen] }),
    })
    setSelected(null)
    await finish(
      r.ok,
      r.ok
        ? decision === 'approve'
          ? t('dataSource.sheet.removed', { count: r.data.applied })
          : t('dataSource.sheet.kept', { count: r.data.applied })
        : r.data.error || t('dataSource.sheet.decisionFailed', { status: r.status })
    )
    setBusy(null)
  }

  const toggle = (id: string) => {
    const next = new Set(chosen)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelected(next)
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
      <div className="md:col-span-3 space-y-4">
        <Section
          title={t('dataSource.sheet.connection')}
          action={
            <Badge tone={state === 'connected' ? 'green' : state === 'needs_reconnect' ? 'red' : 'muted'}>
              {state === 'connected' ? t('dataSource.sheet.connected') : state === 'needs_reconnect' ? t('dataSource.sheet.reconnectNeeded') : t('dataSource.sheet.notConnected')}
            </Badge>
          }
        >
          {state === 'needs_reconnect' && (
            <div className="mb-3">
              <Banner ok={false}>{t('dataSource.sheet.refused')}</Banner>
            </div>
          )}
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
            <Field label={t('dataSource.sheet.account')} value={gsheet.account || (state === 'not_connected' ? '-' : t('dataSource.sheet.noEmail'))} />
            {gsheet.connectedVia && <Field label={t('dataSource.sheet.method')} value={via} />}
            <Field label={t('dataSource.sheet.connected')} value={gsheet.connectedAt ? when(gsheet.connectedAt, tz) : '-'} />
            <Field
              label={t('dataSource.sheet.sheet')}
              value={
                gsheet.spreadsheetId ? (
                  <a href={sheetUrl(gsheet.spreadsheetId)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent-500 hover:underline break-all">
                    {t('dataSource.sheet.openInSheets')} <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                ) : (
                  t('dataSource.sheet.noneYet')
                )
              }
            />
            <Field label={t('dataSource.sheet.schedule')} value={t('dataSource.sheet.manual')} />
          </dl>
        </Section>

        <Section title={t('dataSource.sheet.lastSync')} action={last ? <JobBadge status={last.status} errors={last.errorCount} /> : undefined}>
          {last ? (
            <div className="space-y-3">
              <p className="text-xs text-foreground-muted">
                {took ? t('dataSource.sheet.startedTook', { date: when(last.createdAt, tz), duration: took }) : t('dataSource.sheet.started', { date: when(last.createdAt, tz) })}
              </p>
              <JobDetail key={`${last.id}:${last.status}`} id={last.id} />
            </div>
          ) : (
            <p className="text-sm text-foreground-muted">{state === 'connected' ? t('dataSource.sheet.noSync') : t('dataSource.sheet.connectToSync')}</p>
          )}
        </Section>

        {pending.length > 0 && (
          <Section title={t('dataSource.sheet.left', { count: pending.length })}>
            <p className="text-sm text-foreground-secondary mb-3">{t('dataSource.sheet.leftHelp')}</p>
            <ul className="divide-y divide-border-default rounded-lg border border-border-default">
              {pendingPage.map(p => (
                <li key={p.productId} className="flex items-center gap-2 px-3 py-2 text-sm">
                  {canWrite && <input type="checkbox" aria-label={t('dataSource.sheet.select', { name: p.name })} checked={chosen.has(p.productId)} onChange={() => toggle(p.productId)} />}
                  <span className="text-foreground truncate">{p.name}</span>
                  <span className="ml-auto max-w-[45%] shrink-0 truncate font-mono text-xs text-foreground-muted" title={p.sku ?? undefined}>{p.sku}</span>
                </li>
              ))}
            </ul>
            <Pager control={pendingPager} noun={t('dataSource.sheet.products')} />
            {canWrite && (
              <div className="flex flex-wrap gap-2 mt-3">
                <button type="button" onClick={() => reconcile('approve')} disabled={!!busy || syncing || chosen.size === 0} className={`${btnPrimary} !bg-red-600 hover:!bg-red-700`}>
                  {busy === 'reconcile' ? t('dataSource.sheet.working') : chosen.size === pending.length ? t('dataSource.sheet.removeAll') : t('dataSource.sheet.removeCount', { count: chosen.size })}
                </button>
                <button type="button" onClick={() => reconcile('keep')} disabled={!!busy || syncing || chosen.size === 0} className={btnGhost}>
                  {chosen.size === pending.length ? t('dataSource.sheet.keepAll') : t('dataSource.sheet.keepCount', { count: chosen.size })}
                </button>
              </div>
            )}
          </Section>
        )}
      </div>

      <div className="md:col-span-2 space-y-4 lg:self-start admin-sticky-pane">
        <Section title={t('dataSource.sheet.actions')}>
          {!canWrite ? (
            <p className="text-sm text-foreground-muted">{t('dataSource.sheet.readOnly')}</p>
          ) : (
            <div className="space-y-4">
              <Action
                title={state === 'not_connected' ? t('dataSource.sheet.connectGoogle') : t('dataSource.sheet.reconnectGoogle')}
                text={t('dataSource.sheet.signInHelp')}
              >
                <a href={connectHref(sheetChanged ? sheetInput : undefined)} className={state === 'connected' ? btnGhost : btnPrimary}>
                  <Link2 className="w-4 h-4" /> {state === 'not_connected' ? t('dataSource.sheet.connect') : t('dataSource.sheet.reconnect')}
                </a>
                <div className="mt-2">
                  <SheetOwnCredentials sheet={sheetChanged ? sheetInput : undefined} onDone={finish} />
                </div>
              </Action>
              <Action title={t('dataSource.sheet.createSheet')} text={t('dataSource.sheet.createHelp')}>
                <button type="button" onClick={createSheet} disabled={state !== 'connected' || !!busy || gsheet.canCreate === false} className={btnGhost}>
                  <FilePlus2 className="w-4 h-4" /> {busy === 'create' ? t('dataSource.sheet.creating') : t('dataSource.sheet.createSheet')}
                </button>
                {state === 'connected' && gsheet.canCreate === false && (
                  <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">
                    {gsheet.connectedVia === 'service_account' ? t('dataSource.sheet.noCreateServiceAccount') : t('dataSource.sheet.noCreateDrive')}
                  </p>
                )}
              </Action>
              <Action title={t('dataSource.sheet.syncNow')} text={t('dataSource.sheet.syncHelp')}>
                <input
                  value={sheetInput}
                  onChange={e => setSheetInput(e.target.value)}
                  placeholder={t('dataSource.sheet.linkPlaceholder')}
                  aria-label={t('dataSource.sheet.linkLabel')}
                  className={`${inputCls} mb-2`}
                />
                <button type="button" onClick={syncNow} disabled={state !== 'connected' || !!busy || syncing} className={btnPrimary}>
                  <RefreshCw className={`w-4 h-4 ${busy === 'sync' || syncing ? 'animate-spin' : ''}`} />
                  {busy === 'sync' ? t('dataSource.sheet.queuing') : syncing ? t('dataSource.sheet.syncRunning') : sheetChanged ? t('dataSource.sheet.useAndSync') : t('dataSource.sheet.syncNow')}
                </button>
              </Action>
              {state !== 'not_connected' && (
                <Action title={t('dataSource.sheet.disconnect')} text={t('dataSource.sheet.disconnectHelp')}>
                  <GoogleSheetDisconnect
                    disabled={!!busy || syncing}
                    onDone={async r => {
                      if (r.kind === 'ok') setSheetInput('')
                      await finish(r.kind === 'ok', r.text)
                    }}
                  />
                </Action>
              )}
            </div>
          )}
        </Section>
      </div>
    </div>
  )
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-foreground-muted">{label}</dt>
      <dd className="text-foreground truncate">{value}</dd>
    </div>
  )
}

function Action({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-foreground">{title}</p>
      <p className="text-xs text-foreground-muted">{text}</p>
      <div>{children}</div>
    </div>
  )
}
