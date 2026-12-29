'use client'

import { useState } from 'react'
import { ChevronDown, ChevronRight, Copy, Pencil, RefreshCw, Trash2 } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatDate } from '@jeffi/i18n'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { ActionButton, badgeCls, fieldInputCls, useActionToast, useOverviewData } from '@/components/admin/kit'
import AdminSelect from './AdminSelect'
import Ltr from '@/components/ui/Ltr'

// GET /api/admin/integrations/upi (infra/docs/plans/UPI_UPG_V2.md §4). Kept here so the card doesn't pull in server types.
export interface UpiPhonePeInfo {
  kind?: 'platform' | 'store'
  editable?: boolean
  connected?: boolean
  env?: 'sandbox' | 'production' | null
  clientId?: string | null
  clientVersion?: string | null
  merchantId?: string | null
  webhookAuthSet?: boolean
  webhookUrl?: string | null
}

export interface UpiCollectionInfo {
  provider: 'phonepe' | 'upg' | 'none'
  killed: boolean
  reason?: string | null
  vpa: string | null
  vpaEditable: boolean
  alerts?: {
    address: string | null
    connected: boolean
    lastAlertAt: string | null
    trustedCount30d?: number
    gmailConfirmation?: { code?: string | null; link?: string | null; at?: string | null } | null
  } | null
  phonepe?: UpiPhonePeInfo | null
}

const PROVIDERS: UpiCollectionInfo['provider'][] = ['phonepe', 'upg', 'none']

const EMPTY = { env: 'sandbox', client_id: '', client_secret: '', client_version: '', merchant_id: '', webhook_username: '', webhook_password: '' }
// `id` is the message id under integrations.upi.fields.
const FIELDS: Array<{ k: Exclude<keyof typeof EMPTY, 'env'>; id: string; secret?: boolean; optional?: boolean }> = [
  { k: 'client_id', id: 'clientId' },
  { k: 'client_secret', id: 'clientSecret', secret: true },
  { k: 'client_version', id: 'clientVersion' },
  { k: 'merchant_id', id: 'merchantId', optional: true },
  { k: 'webhook_username', id: 'webhookUsername', optional: true },
  { k: 'webhook_password', id: 'webhookPassword', secret: true, optional: true },
]

const VPA_RE = /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,63}$/
const when = (locale: string, iso?: string | null, timeZone?: string) =>
  iso ? formatDate(iso, locale, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }, timeZone) : null

/** Only Google's own confirmation links are made clickable. */
function googleLink(link?: string | null): string | null {
  try {
    const u = new URL(link || '')
    return u.protocol === 'https:' && (u.hostname === 'google.com' || u.hostname.endsWith('.google.com')) ? u.toString() : null
  } catch {
    return null
  }
}

const subhead = 'text-xs font-semibold uppercase tracking-wide text-foreground-muted'

/** How this store (or the platform) collects UPI: provider in effect, UPI ID, bank-alert forwarding and PhonePe credentials. */
export default function UpiCollectionCard() {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const locale = useLocale()
  const timeZone = useStoreConfig().region?.timeZone
  const { data, error, reload } = useOverviewData<UpiCollectionInfo>('/api/admin/integrations/upi')
  const canWrite = useCanWrite('financial:write')
  const toast = useActionToast()
  const [openState, setOpen] = useState<boolean | null>(null)
  const [testing, setTesting] = useState(false)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState(EMPTY)
  const [vpaEdit, setVpaEdit] = useState<string | null>(null)
  const [vpaSaving, setVpaSaving] = useState(false)

  if (error) return null
  if (!data) return <div className="h-[46px] rounded-xl border border-border-default bg-surface-elevated animate-pulse" />

  const pp: UpiPhonePeInfo = data.phonepe ?? {}
  const alerts = data.alerts ?? null
  const provId = PROVIDERS.includes(data.provider) ? data.provider : 'none'
  // i18n-keys: admin.core.integrations.upi.provider.*
  const prov = { label: t(`integrations.upi.provider.${provId}.label`), why: t(`integrations.upi.provider.${provId}.why`) }
  const needsSetup = !data.killed && (data.provider === 'none' || (data.provider === 'upg' && !alerts?.connected))
  const open = openState ?? needsSetup
  const confirmation = alerts?.gmailConfirmation ?? null
  const confirmLink = googleLink(confirmation?.link)
  const vpaValid = vpaEdit !== null && VPA_RE.test(vpaEdit.trim())

  const summary = prov.label + (data.provider === 'phonepe' ? (pp.clientId ? ` · ${pp.clientId}` : '') : data.vpa ? ` · ${data.vpa}` : '')

  const copy = (v: string) => navigator.clipboard?.writeText(v).then(() => toast.success(t('integrations.shared.copied')))
  const received = when(locale, confirmation?.at, timeZone)
  const trusted = typeof alerts?.trustedCount30d === 'number' && alerts.trustedCount30d > 0 ? alerts.trustedCount30d : 0

  async function call(method: 'POST' | 'PUT' | 'DELETE', body?: unknown, qs = '') {
    const res = await fetch(`/api/admin/integrations/phonepe${qs}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    return { ok: res.ok, data: await res.json().catch(() => ({})) }
  }

  async function test() {
    setTesting(true)
    const { ok, data: r } = await call('POST', undefined, '?action=test')
    setTesting(false)
    if (ok && r.ok) toast.success(r.message)
    else toast.error(r.message || r.error || t('integrations.upi.unreachable'))
  }

  async function save() {
    setSaving(true)
    const body = Object.fromEntries(Object.entries(form).filter(([, v]) => v !== ''))
    const { ok, data: r } = await call('PUT', body)
    setSaving(false)
    if (!ok) return toast.error(r.error || t('integrations.upi.saveFailed'))
    toast.success(r.message || t('integrations.upi.saved'))
    setForm(EMPTY)
    setEditing(false)
    reload()
  }

  async function remove() {
    const { ok, data: r } = await call('DELETE')
    if (!ok) return toast.error(r.error || t('integrations.upi.removeFailed'))
    toast.success(t('integrations.upi.removed'))
    reload()
  }

  async function saveVpa() {
    if (!vpaValid) return
    setVpaSaving(true)
    const res = await fetch('/api/admin/integrations/upi/vpa', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vpa: vpaEdit!.trim() }) }).catch(() => null)
    const r = await res?.json().catch(() => ({}))
    setVpaSaving(false)
    if (!res?.ok) return toast.error(r?.error || t('integrations.upi.vpaSaveFailed'))
    toast.success(t('integrations.upi.vpaSaved'))
    setVpaEdit(null)
    reload()
  }

  return (
    <div className="rounded-xl border border-border-default bg-surface-elevated">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-start sm:px-5">
        <span className="flex min-w-0 items-center gap-2">
          {open ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
          <span className="shrink-0 text-sm font-semibold uppercase tracking-wide text-foreground">{t('integrations.upi.title')}</span>
          <span className="truncate text-xs text-foreground-muted" title={summary}>
            {summary}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {/* i18n-keys: admin.core.integrations.upi.env.* */}
          {data.provider === 'phonepe' && pp.env && <span className={badgeCls(pp.env === 'production' ? 'green' : 'amber')}>{t.has(`integrations.upi.env.${pp.env}`) ? t(`integrations.upi.env.${pp.env}`) : pp.env}</span>}
          {data.killed ? (
            <span className={badgeCls('muted')}>{t('integrations.upi.off')}</span>
          ) : data.provider === 'none' ? (
            <span className={badgeCls('red')}>{t('integrations.upi.notSetUp')}</span>
          ) : data.provider === 'upg' && !alerts?.connected ? (
            <span className={badgeCls('amber')}>{t('integrations.upi.alertsNotConnected')}</span>
          ) : (
            <span className={badgeCls('green')}>{t('integrations.upi.active')}</span>
          )}
        </span>
      </button>

      {open && (
        <div className="space-y-5 max-md:space-y-4 border-t border-border-default p-4 text-sm sm:px-5">
          <div className="space-y-1">
            <p className={subhead}>{t('integrations.upi.inEffect')}</p>
            <p className="font-medium text-foreground">{data.killed ? t('integrations.upi.offWouldUse', { provider: prov.label }) : prov.label}</p>
            <p className="text-xs text-foreground-muted">
              {data.killed ? data.reason || t('integrations.upi.switchedOff') : data.reason || prov.why}
            </p>
          </div>

          <div className="space-y-1.5">
            <p className={subhead}>{t('integrations.upi.vpa')}</p>
            {vpaEdit === null ? (
              <div className="flex flex-wrap items-center gap-2">
                {data.vpa ? <code className="break-all font-mono text-sm text-foreground"><Ltr>{data.vpa}</Ltr></code> : <span className="text-xs text-red-600 dark:text-red-400">{t('integrations.upi.vpaNotSet')}</span>}
                {data.vpa && (
                  <button type="button" title={t('integrations.upi.copyVpa')} aria-label={t('integrations.upi.copyVpa')} onClick={() => copy(data.vpa!)} className="control-sm control-icon shrink-0 border border-border-default">
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                )}
                {data.vpaEditable && canWrite && (
                  <button type="button" onClick={() => setVpaEdit(data.vpa ?? '')} className="control-sm inline-flex items-center gap-1.5 border border-border-default font-medium">
                    <Pencil className="h-3.5 w-3.5" /> {data.vpa ? t('integrations.upi.change') : t('integrations.upi.addVpa')}
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    aria-label={t('integrations.upi.vpa')}
                    autoFocus
                    autoComplete="off"
                    placeholder="yourstore@bank"
                    value={vpaEdit}
                    onChange={e => setVpaEdit(e.target.value.replace(/\s+/g, ''))}
                    onKeyDown={e => {
                      if (e.key === 'Enter') void saveVpa()
                    }}
                    className={`${fieldInputCls} font-mono sm:max-w-xs`}
                  />
                  <div className="flex gap-2">
                    <button type="button" onClick={saveVpa} disabled={vpaSaving || !vpaValid} className="control-md bg-accent-500 font-medium text-white hover:bg-accent-600 disabled:opacity-50">
                      {vpaSaving ? t('integrations.shared.saving') : tc('actions.save')}
                    </button>
                    <button type="button" onClick={() => setVpaEdit(null)} className="control-md border border-border-default font-medium">
                      {tc('actions.cancel')}
                    </button>
                  </div>
                </div>
                {vpaEdit !== '' && !vpaValid && <p className="text-xs text-red-600 dark:text-red-400">{t('integrations.upi.vpaInvalid')}</p>}
              </div>
            )}
            <p className="text-[11px] text-foreground-muted">
              {data.vpaEditable ? t('integrations.upi.vpaHint') : t('integrations.upi.vpaOwnerOnly')}
            </p>
            <p className="text-[11px] text-amber-700 dark:text-amber-400">
              {t('integrations.upi.businessVpa')}
            </p>
          </div>

          {!alerts?.address && data.provider === 'upg' && (
            <div className="space-y-1">
              <p className={subhead}>{t('integrations.upi.bankAlerts')}</p>
              <p className="text-xs text-amber-700 dark:text-amber-400">
                {t('integrations.upi.alertsOff')}
              </p>
            </div>
          )}

          {alerts?.address && data.provider !== 'phonepe' && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className={subhead}>{t('integrations.upi.bankAlerts')}</p>
                <span className={badgeCls(alerts.connected ? 'green' : 'amber')}>{alerts.connected ? t('integrations.upi.connected') : t('integrations.upi.notConnected')}</span>
                <button type="button" onClick={reload} title={t('integrations.upi.refresh')} aria-label={t('integrations.upi.refresh')} className="control-sm control-icon shrink-0 border border-border-default">
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="text-xs text-foreground-muted">
                {t('integrations.upi.forwardIntro')}{' '}
                {alerts.lastAlertAt ? t('integrations.upi.lastAlert', { when: when(locale, alerts.lastAlertAt, timeZone) ?? '' }) : t('integrations.upi.noAlertYet')}
                {trusted ? ` ${t('integrations.upi.verifiedCount', { count: trusted })}` : ''}
              </p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-md bg-surface-secondary px-2 py-1.5 text-xs" title={alerts.address}>{alerts.address}</code>
                <button type="button" title={t('integrations.upi.copyAddress')} aria-label={t('integrations.upi.copyAddress')} onClick={() => copy(alerts.address!)} className="control-sm control-icon shrink-0 border border-border-default">
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
              <ol className="list-decimal space-y-1.5 ps-5 text-xs text-foreground-secondary">
                <li>
                  {t.rich('integrations.upi.stepForwarding', { b: chunks => <span className="font-medium">{chunks}</span> })}
                </li>
                <li>
                  {t('integrations.upi.stepCode')}
                  {confirmation?.code || confirmLink ? (
                    <span className="mt-1 flex flex-wrap items-center gap-2 rounded-md border border-border-default bg-surface-secondary px-2 py-1.5">
                      {confirmation?.code && (
                        <>
                          <span className="text-foreground-muted">{t('integrations.upi.code')}</span>
                          <code className="font-mono text-sm font-semibold text-foreground">{confirmation.code}</code>
                          <button type="button" title={t('integrations.upi.copyCode')} aria-label={t('integrations.upi.copyCode')} onClick={() => copy(confirmation.code!)} className="control-sm control-icon shrink-0 border border-border-default">
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      {confirmLink && (
                        <a href={confirmLink} target="_blank" rel="noopener noreferrer" className="font-medium text-accent-500 hover:underline">
                          {t('integrations.upi.openGmailLink')}
                        </a>
                      )}
                      {received && <span className="text-foreground-muted">{t('integrations.upi.received', { when: received })}</span>}
                    </span>
                  ) : (
                    <span className="mt-1 block text-foreground-muted">{t('integrations.upi.nothingReceived')}</span>
                  )}
                </li>
                <li>
                  {/* `credited` is the word the bank's alert carries, so it is passed in, not translated. */}
                  {t.rich('integrations.upi.stepFilter', {
                    b: chunks => <span className="font-medium">{chunks}</span>,
                    mono: chunks => <span className="font-mono">{chunks}</span>,
                    word: 'credited',
                  })}
                </li>
                <li>{t('integrations.upi.stepTest')}</li>
              </ol>
              <p className="text-[11px] text-foreground-muted">
                {t('integrations.upi.trustNote')}
              </p>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <p className={subhead}>{t('integrations.upi.phonepeAccount')}</p>
              <span className={badgeCls(pp.connected ? 'green' : 'muted')}>{pp.connected ? t('integrations.upi.connected') : t('integrations.upi.notConnected')}</span>
            </div>
            <p className="text-xs text-foreground-muted">
              {t('integrations.upi.phonepeHint')}
            </p>

            {pp.webhookUrl && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-foreground-secondary">{t('integrations.shared.webhook')}</p>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-md bg-surface-secondary px-2 py-1.5 text-xs" title={pp.webhookUrl}>{pp.webhookUrl}</code>
                  <button type="button" title={t('integrations.shared.copy')} aria-label={t('integrations.upi.copyWebhook')} onClick={() => copy(pp.webhookUrl!)} className="control-sm control-icon shrink-0 border border-border-default">
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="text-[11px] text-foreground-muted">
                  {pp.webhookAuthSet
                    ? t('integrations.upi.webhookHelpSet')
                    : t.rich('integrations.upi.webhookHelpMissing', { missing: chunks => <span className="text-red-600 dark:text-red-400">{chunks}</span> })}
                </p>
              </div>
            )}

            {(pp.merchantId || pp.clientVersion) && (
              <p className="text-xs text-foreground-muted [overflow-wrap:anywhere]">
                {pp.merchantId ? t.rich('integrations.upi.merchantIdValue', { value: pp.merchantId, mono: chunks => <span className="font-mono text-foreground">{chunks}</span> }) : null}
                {pp.merchantId && pp.clientVersion ? ' · ' : ''}
                {pp.clientVersion ? t.rich('integrations.upi.clientVersionValue', { value: pp.clientVersion, mono: chunks => <span className="font-mono text-foreground">{chunks}</span> }) : null}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              {canWrite && pp.connected && (
                <button type="button" onClick={test} disabled={testing} className="control-md border border-border-default font-medium disabled:opacity-50">
                  {testing ? t('integrations.shared.testing') : t('integrations.shared.testConnection')}
                </button>
              )}
              {canWrite && pp.editable && !editing && (
                <button type="button" onClick={() => setEditing(true)} className="control-md border border-border-default font-medium">
                  {pp.connected ? t('integrations.upi.changeCredentials') : t('integrations.upi.addCredentials')}
                </button>
              )}
              {canWrite && pp.editable && pp.connected && (
                <ActionButton
                  action={{
                    label: tc('actions.remove'),
                    icon: Trash2,
                    danger: true,
                    onClick: remove,
                    confirm: {
                      title: t('integrations.upi.removeTitle'),
                      message: t('integrations.upi.removeMessage'),
                    },
                  }}
                />
              )}
            </div>

            {editing && (
              <div className="space-y-3 rounded-lg border border-border-default p-3">
                <p className="text-[11px] text-foreground-muted">
                  {t('integrations.upi.credentialsHelp')}
                </p>
                <AdminSelect
                  sm
                  className="[&>label]:mb-1 [&>label]:text-xs"
                  label={t('integrations.upi.environment')}
                  value={form.env}
                  options={[
                    { value: 'sandbox', label: t('integrations.upi.sandboxOption') },
                    { value: 'production', label: t('integrations.upi.productionOption') },
                  ]}
                  onChange={v => setForm({ ...form, env: v })}
                />
                {FIELDS.map(f => {
                  // i18n-keys: admin.core.integrations.upi.fields.*
                  const field = t(`integrations.upi.fields.${f.id}`)
                  return (
                    <label key={f.k} className="block">
                      <span className="mb-1 block text-xs font-medium text-foreground-secondary">
                        {!f.optional ? field : f.secret && pp.webhookAuthSet ? t('integrations.upi.keepField', { field }) : t('integrations.upi.optionalField', { field })}
                      </span>
                      <input type={f.secret ? 'password' : 'text'} autoComplete="off" value={form[f.k]} onChange={e => setForm({ ...form, [f.k]: e.target.value })} className={fieldInputCls} />
                    </label>
                  )
                })}
                <div className="flex gap-2">
                  <button type="button" onClick={save} disabled={saving || !form.client_id || !form.client_secret || !form.client_version} className="control-md bg-accent-500 font-medium text-white hover:bg-accent-600 disabled:opacity-50">
                    {saving ? t('integrations.shared.checking') : t('integrations.shared.saveCredentials')}
                  </button>
                  <button type="button" onClick={() => setEditing(false)} className="control-md border border-border-default font-medium">
                    {tc('actions.cancel')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
