'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, PlugZap, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import ConnectionsGear, { type ConnectionState } from '@/components/admin/ConnectionsGear'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { btnGhost, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { LoadingLines, Sk } from '@/components/admin/kit/skeleton'

type Provider = 'ewaybill' | 'einvoice'
interface ProviderStatus {
  provider: Provider
  connected: boolean
  username: string | null
  baseUrl: string | null
}
interface Status {
  gstin: string | null
  defaults: Record<Provider, string>
  providers: ProviderStatus[]
}

const EMPTY = { username: '', password: '', clientId: '', clientSecret: '', baseUrl: '' }

async function call(url: string, method: string, body?: unknown, offline = ''): Promise<{ ok: boolean; data: any }> {
  try {
    const res = await fetch(url, {
      method,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    return { ok: res.ok, data: await res.json().catch(() => ({})) }
  } catch {
    return { ok: false, data: { error: offline } }
  }
}

/** Header gear on the GST page: the store's own e-way bill / e-invoice API credentials. */
export default function TaxCredentialsGear() {
  const t = useTranslations('admin.commerce')
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<Status | null>(null)
  const load = useCallback(async () => {
    const r = await call('/api/admin/gst/credentials', 'GET')
    if (r.ok) setStatus(r.data)
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const n = status?.providers.filter(p => p.connected).length ?? 0
  const state: ConnectionState = n === 2 ? 'connected' : n === 1 ? 'pending' : 'none'
  return (
    <ConnectionsGear title={t('gst.cred.title')} scope="gst" state={state} open={open} onOpenChange={setOpen}>
      {!status ? (
        <div className="space-y-4">
          <LoadingLines lines={2} />
          {/* i18n-keys: admin.commerce.gst.cred.provider.* */}
          {(['ewaybill', 'einvoice'] as const).map(p => (
            <div key={p} className="rounded-xl border border-border-default p-4 space-y-3">
              <h3 className="text-sm font-semibold text-foreground">{t(`gst.cred.provider.${p}`)}</h3>
              <Sk className="h-3.5 w-2/3" />
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-foreground-secondary">
            {status.gstin ? t('gst.cred.introGstin', { gstin: status.gstin }) : t('gst.cred.intro')}
          </p>
          {!status.gstin && (
            <p className="text-sm text-amber-700 dark:text-amber-400">{t('gst.cred.addGstin')}</p>
          )}
          {status.providers.map(p => (
            <ProviderCard key={p.provider} s={p} defaultBase={status.defaults[p.provider]} onChanged={load} />
          ))}
        </div>
      )}
    </ConnectionsGear>
  )
}

function ProviderCard({
  s,
  defaultBase,
  onChanged,
}: {
  s: ProviderStatus
  defaultBase: string
  onChanged: () => Promise<void>
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  // i18n-keys: admin.commerce.gst.cred.provider.*
  const title = t(`gst.cred.provider.${s.provider}`)
  const canWrite = useCanWrite('gst')
  const confirm = useConfirm()
  const [f, setF] = useState(EMPTY)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState<'save' | 'test' | 'remove' | null>(null)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const ready = !!(f.username.trim() && f.password && f.clientId.trim() && f.clientSecret.trim())

  async function run(kind: 'save' | 'test' | 'remove') {
    if (kind === 'remove' && !(await confirm({ title: t('gst.cred.removeTitle'), message: t('gst.cred.removeMessage', { name: title }), confirmLabel: tc('actions.remove'), variant: 'danger' }))) return
    setBusy(kind)
    setNote(null)
    const offline = t('gst.cred.networkError')
    const r =
      kind === 'save'
        ? await call('/api/admin/gst/credentials', 'POST', { provider: s.provider, ...f, baseUrl: f.baseUrl.trim() || undefined }, offline)
        : kind === 'remove'
          ? await call('/api/admin/gst/credentials', 'DELETE', { provider: s.provider }, offline)
          : await call('/api/admin/gst/credentials/test', 'POST', { provider: s.provider }, offline)
    setBusy(null)
    if (kind === 'test') return setNote({ ok: !!r.data.ok, text: r.data.message || r.data.error || t('gst.cred.testFailed') })
    if (!r.ok) return setNote({ ok: false, text: r.data.error || t('gst.cred.saveFailed') })
    setNote({ ok: true, text: kind === 'save' ? t('gst.cred.saved') : t('gst.cred.removed') })
    setF(EMPTY)
    setEditing(false)
    await onChanged()
  }

  const field = (k: keyof typeof EMPTY, label: string, secret = false, placeholder = '') => (
    <label className="block text-sm space-y-1 min-w-0">
      <span className="block text-foreground-secondary">{label}</span>
      <input
        className={inputCls}
        type={secret ? 'password' : 'text'}
        autoComplete="off"
        placeholder={placeholder}
        value={f[k]}
        onChange={e => setF(p => ({ ...p, [k]: e.target.value }))}
      />
    </label>
  )

  return (
    <div className="rounded-xl border border-border-default p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        <span className={`text-xs ${s.connected ? 'text-green-700 dark:text-green-400' : 'text-foreground-muted'}`}>
          {s.connected ? t('gst.cred.connected') : t('gst.cred.notConnected')}
        </span>
      </div>
      {s.connected && (
        <p className="text-xs text-foreground-muted break-all">
          {s.username ? t('gst.cred.user', { username: s.username }) : ''}
          {s.baseUrl ? ` · ${s.baseUrl}` : ''}
        </p>
      )}
      {canWrite && (editing || !s.connected) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {field('username', t('gst.cred.apiUsername'))}
          {field('password', t('gst.cred.apiPassword'), true)}
          {field('clientId', t('gst.cred.clientId'))}
          {field('clientSecret', t('gst.cred.clientSecret'), true)}
          <div className="sm:col-span-2">{field('baseUrl', t('gst.cred.baseUrl'), false, defaultBase)}</div>
          <p className="sm:col-span-2 text-xs text-foreground-muted">
            {t('gst.cred.help')}
          </p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {canWrite && (editing || !s.connected) && (
          <button type="button" className={btnPrimary} disabled={!!busy || !ready} onClick={() => run('save')}>
            {busy === 'save' && <Loader2 className="w-4 h-4 animate-spin" />} {tc('actions.save')}
          </button>
        )}
        {canWrite && s.connected && !editing && (
          <button type="button" className={btnGhost} onClick={() => setEditing(true)}>
            {t('gst.cred.replace')}
          </button>
        )}
        {s.connected && (
          <button type="button" className={btnGhost} disabled={!!busy} onClick={() => run('test')}>
            {busy === 'test' ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlugZap className="w-4 h-4" />} {t('gst.cred.test')}
          </button>
        )}
        {canWrite && s.connected && (
          <button type="button" className={`${btnGhost} !text-red-600 dark:!text-red-400`} disabled={!!busy} onClick={() => run('remove')}>
            <Trash2 className="w-4 h-4" /> {tc('actions.remove')}
          </button>
        )}
      </div>
      {note && <p className={`text-xs break-words ${note.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>{note.text}</p>}
    </div>
  )
}
